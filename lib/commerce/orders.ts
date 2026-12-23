import type { Client } from "pg";
import { withDb, withTransaction } from "@/lib/db";
import { ApiError } from "@/lib/utils/http";

const STAGES = [
  { status: "PLACED", seconds: 0 },
  { status: "ACCEPTED", seconds: 10 },
  { status: "PREPARING", seconds: 30 },
  { status: "OUT_FOR_DELIVERY", seconds: 75 },
  { status: "DELIVERED", seconds: 120 },
] as const;

type OrderStatus =
  typeof STAGES[number]["status"] | "CANCELLED";

interface OrderRow {
  id: string;
  user_id: string;
  status: OrderStatus;
  total: number;
  delivery_address: string;
  delivery_eta_minutes: number;
  placed_at: Date;
  updated_at: Date;
  cancelled_at: Date | null;
}

const ORDER_COLUMNS = `
  id, user_id, status, total,
  delivery_address, delivery_eta_minutes,
  placed_at, updated_at, cancelled_at
`;

function targetIndex(order: OrderRow) {
  const elapsed = (Date.now() - order.placed_at.getTime()) / 1000;

  let index = 0;

  for (let i = 0; i < STAGES.length; i++) {
    if (elapsed >= STAGES[i].seconds) {
      index = i;
    }
  }

  return index;
}

function currentStatus(order: OrderRow): OrderStatus {
  if (order.status === "CANCELLED") return "CANCELLED";

  const stored = STAGES.findIndex(
    stage => stage.status === order.status
  );

  return STAGES[Math.max(stored, targetIndex(order))].status;
}

async function loadOrder(
  client: Client,
  userId: string,
  orderId: string
) {
  const result = await client.query<OrderRow>(
    `SELECT ${ORDER_COLUMNS}
     FROM orders
     WHERE user_id = $1 AND id = $2
     FOR UPDATE`,
    [userId, orderId]
  );

  if (!result.rows[0]) {
    throw new ApiError(
      404, "ORDER_NOT_FOUND",
      "Order not found"
    );
  }

  return result.rows[0];
}

async function advanceOrder(client: Client, order: OrderRow) {
  if (order.status === "CANCELLED") return order;

  const current = STAGES.findIndex(
    stage => stage.status === order.status
  );

  const target = targetIndex(order);

  if (target <= current) return order;

  for (let i = current + 1; i <= target; i++) {
    const stage = STAGES[i];

    await client.query(
      `INSERT INTO order_events(order_id, status, created_at)
       VALUES ($1,$2,$3)`,
      [
        order.id,
        stage.status,
        new Date(
          order.placed_at.getTime() + stage.seconds * 1000
        ),
      ]
    );
  }

  const updated = await client.query<OrderRow>(
    `UPDATE orders SET status = $2, updated_at = NOW()
     WHERE id = $1
     RETURNING ${ORDER_COLUMNS}`,
    [order.id, STAGES[target].status]
  );

  return updated.rows[0];
}

function publicOrder(order: OrderRow) {
  return {
    order_id: order.id,
    status: currentStatus(order),
    total: order.total,
    delivery_address: order.delivery_address,
    delivery_eta_minutes: order.delivery_eta_minutes,
    placed_at: order.placed_at,
    cancelled_at: order.cancelled_at,
  };
}

export async function trackOrder(userId: string, orderId: string) {
  return withTransaction(async client => {
    const order = await advanceOrder(
      client,
      await loadOrder(client, userId, orderId)
    );

    const items = await client.query(
      `SELECT dish_id, restaurant_id, dish_name, quantity, unit_price
       FROM order_items
       WHERE order_id = $1
       ORDER BY dish_id`,
      [order.id]
    );

    const events = await client.query(
      `SELECT status, created_at
       FROM order_events
       WHERE order_id = $1
       ORDER BY created_at, id`,
      [order.id]
    );

    return {
      ...publicOrder(order),
      items: items.rows,
      events: events.rows,
      simulated: true,
    };
  });
}

export async function cancelOrder(userId: string, orderId: string) {
  return withTransaction(async client => {
    const order = await advanceOrder(
      client,
      await loadOrder(client, userId, orderId)
    );

    if (order.status === "CANCELLED") {
      return publicOrder(order);
    }

    if (
      order.status === "OUT_FOR_DELIVERY" ||
      order.status === "DELIVERED"
    ) {
      throw new ApiError(
        409, "CANCELLATION_NOT_ALLOWED",
        "The order can no longer be cancelled"
      );
    }

    const result = await client.query<OrderRow>(
      `UPDATE orders SET
         status = 'CANCELLED',
         cancelled_at = NOW(),
         updated_at = NOW()
       WHERE id = $1
       RETURNING ${ORDER_COLUMNS}`,
      [order.id]
    );

    await client.query(
      `INSERT INTO order_events(order_id, status)
       VALUES ($1, 'CANCELLED')`,
      [order.id]
    );

    return publicOrder(result.rows[0]);
  });
}

export async function listOrders(userId: string) {
  return withDb(async client => {
    const result = await client.query<OrderRow>(
      `SELECT ${ORDER_COLUMNS}
       FROM orders
       WHERE user_id = $1
       ORDER BY placed_at DESC
       LIMIT 50`,
      [userId]
    );

    return {
      orders: result.rows.map(publicOrder),
    };
  });
}
