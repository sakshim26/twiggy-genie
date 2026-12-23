import { randomUUID } from "node:crypto";
import { withDb, withTransaction } from "@/lib/db";
import { ApiError } from "@/lib/utils/http";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import {
  issueSession,
  PROFILE_COLUMNS,
  type UserProfile,
} from "@/lib/auth/session";
import {
  CITY_LOCATIONS,
  type SignupInput,
  type EvalProfile,
  type ProfilePatch,
} from "@/lib/schemas/profile";

export async function signup(input: SignupInput) {
  const passwordHash = await hashPassword(input.password);
  const location = CITY_LOCATIONS[input.city];

  try {
    return await withTransaction(async client => {
      const result = await client.query<UserProfile>(
        `INSERT INTO users (
           email, display_name, password_hash,
           diet, allergens, city, address, lat, lng, budget
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         RETURNING ${PROFILE_COLUMNS}`,
        [
          input.email, input.display_name, passwordHash,
          input.diet, input.allergens, input.city,
          input.address,
          input.lat ?? location.lat,
          input.lng ?? location.lng,
          input.budget,
        ]
      );

      const user = result.rows[0];

      await client.query(
        "INSERT INTO carts(user_id) VALUES ($1)",
        [user.id]
      );

      const token = await issueSession(client, user.id);

      return { user, token };
    });
  } catch (error) {
    if ((error as { code?: string }).code === "23505") {
      throw new ApiError(
        409,
        "EMAIL_EXISTS",
        "An account with this email already exists"
      );
    }

    throw error;
  }
}

export async function login(email: string, password: string) {
  return withDb(async client => {
    const result = await client.query<
      UserProfile & { password_hash: string | null }
    >(
      `SELECT ${PROFILE_COLUMNS}, password_hash
       FROM users
       WHERE LOWER(email) = $1 AND NOT is_eval`,
      [email]
    );

    const record = result.rows[0];

    const valid = await verifyPassword(
      password,
      record?.password_hash ?? null
    );

    if (!record || !valid) {
      throw new ApiError(
        401,
        "INVALID_CREDENTIALS",
        "Incorrect email or password"
      );
    }

    const { password_hash, ...user } = record;

    const token = await issueSession(client, user.id);

    return { user, token };
  });
}

export async function createEvalUser(profile: EvalProfile) {
  const location = CITY_LOCATIONS[profile.city];

  return withTransaction(async client => {
    const result = await client.query<{ id: string }>(
      `INSERT INTO users (
         email, display_name, is_eval, diet,
         allergens, city, address, lat, lng, budget
       )
       VALUES ($1,$2,TRUE,$3,$4,$5,$6,$7,$8,$9)
       RETURNING id`,
      [
        `eval+${randomUUID()}@twiggy.invalid`,
        "Evaluation user",
        profile.diet,
        profile.allergens,
        profile.city,
        `Evaluation address, ${profile.city}`,
        location.lat,
        location.lng,
        profile.budget,
      ]
    );

    const userId = result.rows[0].id;

    await client.query(
      "INSERT INTO carts(user_id) VALUES ($1)",
      [userId]
    );

    return issueSession(client, userId);
  });
}

export async function updateProfile(
  userId: string,
  patch: ProfilePatch
) {
  return withTransaction(async client => {
    const existing = await client.query<UserProfile>(
      `SELECT ${PROFILE_COLUMNS}
       FROM users WHERE id = $1 FOR UPDATE`,
      [userId]
    );

    const current = existing.rows[0];

    if (!current) {
      throw new ApiError(404, "USER_NOT_FOUND", "User not found");
    }

    const next = { ...current, ...patch };
    const cityChanged = next.city !== current.city;
    const addressChanged = next.address !== current.address;

    if (cityChanged && patch.address === undefined) {
      throw new ApiError(
        400, "ADDRESS_REQUIRED",
        "Provide a new address when changing city"
      );
    }

    if ((cityChanged || addressChanged) && patch.lat === undefined) {
      const location = CITY_LOCATIONS[next.city];
      next.lat = location.lat;
      next.lng = location.lng;
    }

    const safetyChanged =
      next.diet !== current.diet ||
      JSON.stringify(next.allergens) !== JSON.stringify(current.allergens) ||
      cityChanged || addressChanged ||
      next.lat !== current.lat || next.lng !== current.lng;

    const updated = await client.query<UserProfile>(
      `UPDATE users SET
         display_name = $2, diet = $3, allergens = $4,
         city = $5, address = $6, lat = $7, lng = $8,
         budget = $9, profile_version = profile_version + 1,
         updated_at = NOW()
       WHERE id = $1
       RETURNING ${PROFILE_COLUMNS}`,
      [
        userId, next.display_name, next.diet, next.allergens,
        next.city, next.address, next.lat, next.lng, next.budget,
      ]
    );

    if (safetyChanged) {
      await client.query(
        `DELETE FROM cart_items ci
         USING carts c
         WHERE ci.cart_id = c.id AND c.user_id = $1`,
        [userId]
      );

      await client.query(
        `UPDATE carts SET version = version + 1,
           constraints = '{}', updated_at = NOW()
         WHERE user_id = $1`,
        [userId]
      );
    }

    return {
      user: updated.rows[0],
      cart_cleared: safetyChanged,
    };
  });
}
