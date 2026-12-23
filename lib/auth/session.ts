import { createHash, randomBytes } from "node:crypto";
import type { Client } from "pg";
import { withDb } from "@/lib/db";
import { ApiError } from "@/lib/utils/http";
import type { City } from "@/lib/schemas/profile";

export const SESSION_SECONDS = 7 * 24 * 60 * 60;
export const COOKIE_NAME = "twiggy_session";

export const PROFILE_COLUMNS = `
  id, email, display_name, diet, allergens,
  city, address, lat, lng, budget,
  profile_version, is_eval
`;

export interface UserProfile {
  id: string;
  email: string;
  display_name: string;
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  city: City;
  address: string;
  lat: number;
  lng: number;
  budget: number;
  profile_version: number;
  is_eval: boolean;
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function issueSession(
  client: Client,
  userId: string
) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_SECONDS * 1000);

  await client.query(
    `INSERT INTO sessions(token_hash, user_id, expires_at)
     VALUES ($1, $2, $3)`,
    [hashToken(token), userId, expiresAt]
  );

  return token;
}

export function readToken(
  request: Request,
  bearerOnly = false
): string | null {
  const auth = request.headers.get("authorization");

  if (auth) {
    return auth.match(/^Bearer ([A-Za-z0-9_-]{43})$/i)?.[1] ?? null;
  }

  if (bearerOnly) return null;

  const cookies = request.headers.get("cookie") ?? "";

  const cookie = cookies.split(";")
    .map(value => value.trim())
    .find(value => value.startsWith(`${COOKIE_NAME}=`));

  const token = cookie?.slice(COOKIE_NAME.length + 1);

  return token && /^[A-Za-z0-9_-]{43}$/.test(token)
    ? token
    : null;
}

export async function requireUser(
  request: Request,
  bearerOnly = false
): Promise<UserProfile> {
  const token = readToken(request, bearerOnly);

  if (!token) {
    throw new ApiError(401, "UNAUTHORIZED", "Authentication required");
  }

  return withDb(async client => {
    const result = await client.query<UserProfile>(
      `SELECT
         u.id, u.email, u.display_name, u.diet, u.allergens,
         u.city, u.address, u.lat, u.lng, u.budget,
         u.profile_version, u.is_eval
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1
         AND s.revoked_at IS NULL
         AND s.expires_at > NOW()`,
      [hashToken(token)]
    );

    if (!result.rows[0]) {
      throw new ApiError(401, "INVALID_SESSION", "Invalid or expired session");
    }

    return result.rows[0];
  });
}

export async function revokeSession(request: Request) {
  const token = readToken(request);

  if (!token) return;

  await withDb(client => client.query(
    "UPDATE sessions SET revoked_at = NOW() WHERE token_hash = $1",
    [hashToken(token)]
  ));
}

export function sessionCookie(request: Request, token: string) {
  const secure = new URL(request.url).protocol === "https:";

  return `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${
    SESSION_SECONDS
  }${secure ? "; Secure" : ""}`;
}

export function clearSessionCookie(request: Request) {
  const secure = new URL(request.url).protocol === "https:";

  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${
    secure ? "; Secure" : ""
  }`;
}
