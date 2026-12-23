import type { Client } from "pg";
import { createHash } from "node:crypto";
import { withTransaction } from "@/lib/db";
import { ApiError } from "@/lib/utils/http";
import {
  PROFILE_COLUMNS,
  type UserProfile,
} from "@/lib/auth/session";
import {
  type CartMutation,
  type OrderConstraints,
  orderConstraintsSchema,
} from "@/lib/schemas/commerce";
import { normalizeAllergens } from "@/lib/schemas/profile";
import { DISH_SELECT, findDish, publicDish } from "@/lib/commerce/catalogue";
import { policyIssues } from "@/lib/guardrails/policy";
import type { CatalogueDish } from "@/lib/commerce/types";

export interface CartRow {
  id: string;
  user_id: string;
  version: number;
  constraints: OrderConstraints;
}

const dietRanks = {
  jain: 0,
  veg: 1,
  eggetarian: 2,
  nonveg: 3,
};

export function mergeConstraints(
  ...sources: OrderConstraints[]
): OrderConstraints {
  const result: OrderConstraints = {};

  for (const source of sources) {
    if (source.max_total !== undefined) {
      result.max_total = Math.min(
        result.max_total ?? Infinity,
        source.max_total
      );
    }

    if (source.max_eta_minutes !== undefined) {
      result.max_eta_minutes = Math.min(
        result.max_eta_minutes ?? Infinity,
        source.max_eta_minutes
      );
    }

    if (
      source.diet &&
      (!result.diet ||
        dietRanks[source.diet] < dietRanks[result.diet])
    ) {
      result.diet = source.diet;
    }

    if (source.exclude_allergens?.length) {
      result.exclude_allergens = normalizeAllergens([
        ...(result.exclude_allergens ?? []),
        ...source.exclude_allergens,
      ]);
    }
  }

  return result;
}

export async function lockCart(client: Client, userId: string) {
  const users = await client.query<UserProfile>(
    `SELECT ${PROFILE_COLUMNS}
     FROM users WHERE id = $1 FOR UPDATE`,
    [userId]
  );

  const user = users.rows[0];

  if (!user) {
    throw new ApiError(404, "USER_NOT_FOUND", "User not found");
  }

  await client.query(
    `INSERT INTO carts(user_id)
     VALUES ($1) ON CONFLICT(user_id) DO NOTHING`,
    [userId]
  );

  const carts = await client.query<CartRow>(
    `SELECT id, user_id, version, constraints
     FROM carts WHERE user_id = $1 FOR UPDATE`,
    [userId]
  );

  const cart = carts.rows[0];
  cart.constraints = orderConstraintsSchema.parse(cart.constraints);

  return { user, cart };
}

export async function getCartSnapshot(
  client: Client,
  user: UserProfile,
  cart: CartRow
) {
  const records = await client.query<
    CatalogueDish & { quantity: number }
  >(
    `${DISH_SELECT.replace("SELECT", "SELECT ci.quantity,")}
     JOIN cart_items ci ON ci.dish_id = d.id
     WHERE ci.cart_id = $1
     ORDER BY d.id
     FOR SHARE OF d, r`,
    [cart.id]
  );

  const items = records.rows.map(dish => ({
    ...publicDish(dish, user),
    restaurant_name: dish.restaurant_name,
    quantity: dish.quantity,
    line_total: dish.price * dish.quantity,
    violations: policyIssues(dish, user, cart.constraints),
  }));

  const total = items.reduce((sum, item) => sum + item.line_total, 0);

  const deliveryEta = Math.max(
    0,
    ...items.map(item => item.delivery_eta_minutes)
  );

  const violations = items.flatMap(item =>
    item.violations.map(issue => ({
      ...issue,
      dish_id: item.id,
    }))
  );

  if (
    cart.constraints.max_total !== undefined &&
    total > cart.constraints.max_total
  ) {
    violations.push({
      code: "BUDGET_LIMIT_EXCEEDED",
      message: "Cart exceeds the explicit spending limit",
      dish_id: "",
    });
  }

  return {
    cart_id: cart.id,
    version: cart.version,
    profile_version: user.profile_version,
    items,
    total,
    delivery_eta_minutes: deliveryEta,
    constraints: cart.constraints,
    default_budget: user.budget,
    over_default_budget: total > user.budget,
    requires_high_value_confirmation: total > 2000,
    violations,
  };
}

export type CartSnapshot = Awaited<
  ReturnType<typeof getCartSnapshot>
>;

export function snapshotHash(
  snapshot: CartSnapshot,
  user: UserProfile
) {
  return createHash("sha256").update(JSON.stringify({
    snapshot,
    user_id: user.id,
    address: user.address,
    city: user.city,
    lat: user.lat,
    lng: user.lng,
  })).digest("hex");
}

export function assertCheckoutAllowed(snapshot: CartSnapshot) {
  if (!snapshot.items.length) {
    throw new ApiError(409, "EMPTY_CART", "Cart is empty");
  }

  const issue = snapshot.violations[0];

  if (issue) {
    throw new ApiError(409, issue.code, issue.message);
  }
}

export async function viewCart(userId: string) {
  return withTransaction(async client => {
    const { user, cart } = await lockCart(client, userId);
    return getCartSnapshot(client, user, cart);
  });
}

async function getQuantity(
  client: Client,
  cartId: string,
  dishId: string
) {
  const result = await client.query<{ quantity: number }>(
    `SELECT quantity FROM cart_items
     WHERE cart_id = $1 AND dish_id = $2`,
    [cartId, dishId]
  );

  return result.rows[0]?.quantity ?? 0;
}

async function setQuantity(
  client: Client,
  cartId: string,
  dishId: string,
  quantity: number
) {
  if (quantity < 0 || quantity > 100) {
    throw new ApiError(
      400, "INVALID_QUANTITY",
      "Quantity must be between zero and 100"
    );
  }

  if (quantity === 0) {
    await client.query(
      `DELETE FROM cart_items
       WHERE cart_id = $1 AND dish_id = $2`,
      [cartId, dishId]
    );

    return;
  }

  await client.query(
    `INSERT INTO cart_items(cart_id, dish_id, quantity)
     VALUES ($1, $2, $3)
     ON CONFLICT(cart_id, dish_id) DO UPDATE
     SET quantity = EXCLUDED.quantity`,
    [cartId, dishId, quantity]
  );
}

export async function mutateCart(
  userId: string,
  input: CartMutation
) {
  return withTransaction(async client => {
    const { user, cart } = await lockCart(client, userId);

    const operation = input.operation ?? "add";

    let constraints = mergeConstraints(
      cart.constraints,
      orderConstraintsSchema.parse(input),
      input.constraints ?? {}
    );

    if (operation === "clear") {
      await client.query(
        "DELETE FROM cart_items WHERE cart_id = $1",
        [cart.id]
      );

      constraints = {};
    } else {
      const dishId = input.dish_id;

      if (!dishId) {
        throw new ApiError(
          400, "DISH_ID_REQUIRED", "Provide a dish ID"
        );
      }

      if (operation === "remove") {
        await setQuantity(client, cart.id, dishId, 0);
      } else if (operation === "set" && input.quantity === 0) {
        await setQuantity(client, cart.id, dishId, 0);
      } else {
        const dish = await findDish(client, dishId);

        const issue = policyIssues(
          dish, user, constraints
        )[0];

        if (issue) {
          throw new ApiError(409, issue.code, issue.message);
        }

        const current = await getQuantity(
          client, cart.id, dishId
        );

        if (operation === "replace") {
          const oldId = input.replace_dish_id;

          if (!oldId) {
            throw new ApiError(
              400, "REPLACEMENT_ID_REQUIRED",
              "Specify the dish being replaced"
            );
          }

          const oldQuantity = await getQuantity(
            client, cart.id, oldId
          );

          if (!oldQuantity) {
            throw new ApiError(
              404, "CART_ITEM_NOT_FOUND",
              "Dish to replace is not in the cart"
            );
          }

          const quantity = input.quantity ?? oldQuantity;

          if (quantity < 1) {
            throw new ApiError(
              400, "INVALID_QUANTITY",
              "Replacement quantity must be positive"
            );
          }

          await setQuantity(client, cart.id, oldId, 0);

          await setQuantity(
            client,
            cart.id,
            dishId,
            oldId === dishId ? quantity : current + quantity
          );
        } else if (operation === "set") {
          if (input.quantity === undefined) {
            throw new ApiError(
              400, "QUANTITY_REQUIRED",
              "Specify the new quantity"
            );
          }

          await setQuantity(
            client, cart.id, dishId, input.quantity
          );
        } else {
          const quantity = input.quantity ?? 1;

          if (quantity < 1) {
            throw new ApiError(
              400, "INVALID_QUANTITY",
              "Quantity must be positive"
            );
          }

          await setQuantity(
            client, cart.id, dishId, current + quantity
          );
        }
      }
    }

    const count = await client.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count
       FROM cart_items WHERE cart_id = $1`,
      [cart.id]
    );

    if (count.rows[0].count > 50) {
      throw new ApiError(
        409, "CART_TOO_LARGE",
        "A cart can contain at most 50 distinct dishes"
      );
    }

    if (count.rows[0].count === 0) {
      constraints = {};
    }

    const updated = await client.query<CartRow>(
      `UPDATE carts SET
         version = version + 1,
         constraints = $2::jsonb,
         updated_at = NOW()
       WHERE id = $1
       RETURNING id, user_id, version, constraints`,
      [cart.id, JSON.stringify(constraints)]
    );

    const snapshot = await getCartSnapshot(
      client, user, updated.rows[0]
    );

    const reducing =
      operation === "clear" ||
      operation === "remove" ||
      (operation === "set" && input.quantity === 0);

    if (!reducing && snapshot.violations.length) {
      const issue = snapshot.violations[0];

      throw new ApiError(409, issue.code, issue.message);
    }

    return snapshot;
  });
}
