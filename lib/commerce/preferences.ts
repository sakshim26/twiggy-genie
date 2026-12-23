import { withDb } from "@/lib/db";

export interface OrderPreference {
  dish_id: string;
  restaurant_id: string;
  dish_name: string;
  restaurant_name: string;
  order_count: number;
  last_ordered_at: Date;
}

export async function getOrderPreferences(
  userId: string,
): Promise<OrderPreference[]> {
  return withDb(async client => {
    const result = await client.query<OrderPreference>(
      `
      SELECT
        oi.dish_id,
        oi.restaurant_id,
        oi.dish_name,
        r.name AS restaurant_name,
        COUNT(DISTINCT o.id)::int AS order_count,
        MAX(o.placed_at) AS last_ordered_at
      FROM orders o
      JOIN order_items oi
        ON oi.order_id = o.id
      JOIN restaurants r
        ON r.id = oi.restaurant_id
      WHERE o.user_id = $1
        AND o.status <> 'CANCELLED'
      GROUP BY
        oi.dish_id,
        oi.restaurant_id,
        oi.dish_name,
        r.name
      ORDER BY
        order_count DESC,
        last_ordered_at DESC,
        oi.dish_id
      LIMIT 5
      `,
      [userId],
    );

    return result.rows;
  });
}
