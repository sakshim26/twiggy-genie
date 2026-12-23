import type { Client } from "pg";
import type { UserProfile } from "@/lib/auth/session";
import { withTransaction } from "@/lib/db";
import { ApiError } from "@/lib/utils/http";
import type {
  PreviewOrderInput,
  PlaceOrderInput,
} from "@/lib/schemas/commerce";
import {
  assertCheckoutAllowed,
  getCartSnapshot,
  lockCart,
  snapshotHash,
  type CartSnapshot,
} from "@/lib/commerce/cart";

const CONFIRMATION_TTL_MS = 5 * 60 * 1000;

interface ConfirmationRow {
  id: string;
  cart_version: number;
  profile_version: number;
  snapshot_hash: string;
  high_value_acknowledged: boolean;
  budget_acknowledged: boolean;
  expires_at: Date;
  consumed_at: Date | null;
}

async function validateConfirmation(
  client: Client,
  user: UserProfile,
  snapshot: CartSnapshot,
  confirmationId: string
) {
  const result = await client.query<ConfirmationRow>(
    `SELECT id, cart_version, profile_version, snapshot_hash,
       high_value_acknowledged, budget_acknowledged,
       expires_at, consumed_at
     FROM confirmations
     WHERE id = $1 AND user_id = $2 AND cart_id = $3
     FOR UPDATE`,
    [confirmationId, user.id, snapshot.cart_id]
  );

  const confirmation = result.rows[0];

  if (!confirmation) {
    throw new ApiError(
      409, "INVALID_CONFIRMATION",
      "Valid order confirmation required"
    );
  }

  if (confirmation.consumed_at) {
    throw new ApiError(
      409, "CONFIRMATION_USED",
      "This confirmation has already been used"
    );
  }

  if (confirmation.expires_at.getTime() <= Date.now()) {
    throw new ApiError(
      409, "CONFIRMATION_EXPIRED",
      "Order confirmation has expired"
    );
  }

  if (
    confirmation.cart_version !== snapshot.version ||
    confirmation.profile_version !== user.profile_version ||
    confirmation.snapshot_hash !== snapshotHash(snapshot, user)
  ) {
    throw new ApiError(
      409, "STALE_CONFIRMATION",
      "The cart or profile changed. Preview the order again"
    );
  }

  return confirmation;
}

export async function previewOrder(
  userId: string,
  input: PreviewOrderInput
) {
  return withTransaction(async client => {
    const { user, cart } = await lockCart(client, userId);

    const snapshot = await getCartSnapshot(client, user, cart);
    assertCheckoutAllowed(snapshot);

    let highValueAcknowledged = false;
    let budgetAcknowledged = false;

    if (input.acknowledge_high_value || input.acknowledge_budget) {
      if (!input.confirmation_id) {
        throw new ApiError(
          409, "PRIOR_PREVIEW_REQUIRED",
          "A previous order preview is required before acknowledgment"
        );
      }
    }

    if (input.confirmation_id) {
      const prior = await validateConfirmation(
        client, user, snapshot, input.confirmation_id
      );

      highValueAcknowledged =
        prior.high_value_acknowledged ||
        Boolean(input.acknowledge_high_value);

      budgetAcknowledged =
        prior.budget_acknowledged ||
        Boolean(input.acknowledge_budget);

      await client.query(
        "UPDATE confirmations SET consumed_at = NOW() WHERE id = $1",
        [prior.id]
      );
    }

    const expiresAt = new Date(
      Date.now() + CONFIRMATION_TTL_MS
    );

    const result = await client.query<{ id: string }>(
      `INSERT INTO confirmations (
         user_id, cart_id, cart_version,
         profile_version, snapshot_hash, snapshot,
         total, high_value_acknowledged,
         budget_acknowledged, expires_at
       )
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10)
       RETURNING id`,
      [
        user.id, cart.id, cart.version,
        user.profile_version,
        snapshotHash(snapshot, user),
        JSON.stringify(snapshot),
        snapshot.total,
        highValueAcknowledged,
        budgetAcknowledged,
        expiresAt,
      ]
    );

    return {
      confirmation_id: result.rows[0].id,
      expires_at: expiresAt.toISOString(),
      cart: snapshot,
      delivery_address: user.address,
      requires_budget_confirmation:
        snapshot.over_default_budget && !budgetAcknowledged,
      requires_high_value_confirmation:
        snapshot.requires_high_value_confirmation &&
        !highValueAcknowledged,
      requires_user_confirmation: true,
    };
  });
}

export async function placeOrder(
  userId: string,
  input: PlaceOrderInput
) {
  return withTransaction(async client => {
    const { user, cart } = await lockCart(client, userId);

    const snapshot = await getCartSnapshot(client, user, cart);

    const confirmation = await validateConfirmation(
      client, user, snapshot, input.confirmation_id
    );

    assertCheckoutAllowed(snapshot);

    if (
      snapshot.requires_high_value_confirmation &&
      !confirmation.high_value_acknowledged
    ) {
      throw new ApiError(
        409, "HIGH_VALUE_CONFIRMATION_REQUIRED",
        "Orders above 2000 INR require additional acknowledgment"
      );
    }

    if (
      snapshot.over_default_budget &&
      !confirmation.budget_acknowledged
    ) {
      throw new ApiError(
        409, "BUDGET_CONFIRMATION_REQUIRED",
        "The order exceeds your default budget"
      );
    }

    const consumed = await client.query(
      `UPDATE confirmations SET consumed_at = NOW()
       WHERE id = $1
         AND consumed_at IS NULL
         AND expires_at > NOW()
       RETURNING id`,
      [confirmation.id]
    );

    if (!consumed.rowCount) {
      throw new ApiError(
        409, "INVALID_CONFIRMATION",
        "Confirmation is no longer valid"
      );
    }

    const result = await client.query<{
      id: string;
      status: string;
      placed_at: Date;
    }>(
      `INSERT INTO orders (
         user_id, confirmation_id, total,
         delivery_address, delivery_eta_minutes, snapshot
       )
       VALUES ($1,$2,$3,$4,$5,$6::jsonb)
       RETURNING id, status, placed_at`,
      [
        user.id, confirmation.id, snapshot.total,
        user.address, snapshot.delivery_eta_minutes,
        JSON.stringify(snapshot),
      ]
    );

    const order = result.rows[0];

    const orderItems = snapshot.items.map(item => ({
      dish_id: item.id,
      restaurant_id: item.restaurant_id,
      dish_name: item.name,
      quantity: item.quantity,
      unit_price: item.price,
      snapshot: item,
    }));

    await client.query(
      `INSERT INTO order_items (
         order_id, dish_id, restaurant_id,
         dish_name, quantity, unit_price, snapshot
       )
       SELECT $1::uuid, dish_id, restaurant_id,
         dish_name, quantity, unit_price, snapshot
       FROM jsonb_to_recordset($2::jsonb) AS item (
         dish_id TEXT, restaurant_id TEXT,
         dish_name TEXT, quantity INTEGER,
         unit_price INTEGER, snapshot JSONB
       )`,
      [order.id, JSON.stringify(orderItems)]
    );

    await client.query(
      `INSERT INTO order_events(order_id, status)
       VALUES ($1, 'PLACED')`,
      [order.id]
    );

    await client.query(
      "DELETE FROM cart_items WHERE cart_id = $1",
      [cart.id]
    );

    await client.query(
      `UPDATE carts
       SET version = version + 1,
         constraints = '{}', updated_at = NOW()
       WHERE id = $1`,
      [cart.id]
    );

    return {
      order_id: order.id,
      status: order.status,
      total: snapshot.total,
      delivery_eta_minutes: snapshot.delivery_eta_minutes,
      placed_at: order.placed_at,
      items: snapshot.items,
    };
  });
}
