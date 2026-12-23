import { z } from "zod";

import { getOrderPreferences } from "@/lib/commerce/preferences";
import { listOrders } from "@/lib/commerce/orders";

import {
  cartOutputSchema,
  previewOutputSchema,
} from "@/lib/mcp/schemas";

import type { McpExecutor } from "./mcp-executor";
import type { EmitEvent } from "./events";
import type { PendingApproval } from "./state";

import {
  createPending,
  emitPreview,
  describePreview,
} from "./approval";

export type OrderAction =
  | { kind: "track"; orderId?: string }
  | { kind: "usual"; prepare: boolean }
  | { kind: "reorder"; orderId: string };

const uuid =
  "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

export function parseOrderAction(message: string): OrderAction | null {
  const normalized = message
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/g, "")
    .replace(/\s+/g, " ");

  const track = normalized.match(
    new RegExp(`^track order (${uuid})$`),
  );

  if (track) {
    return { kind: "track", orderId: track[1] };
  }

  if (/^track (?:my |the )?(?:latest )?order$/.test(normalized)) {
    return { kind: "track" };
  }

  const reorder = normalized.match(
    new RegExp(`^reorder order (${uuid})$`),
  );

  if (reorder) {
    return { kind: "reorder", orderId: reorder[1] };
  }

  if (
    /^(?:please )?(?:order|get me|reorder|repeat) my usual(?: meal)?$/
      .test(normalized)
  ) {
    return { kind: "usual", prepare: true };
  }

  if (
    /^(?:what is |what's |show me )?my usual(?: meal)?$/
      .test(normalized)
  ) {
    return { kind: "usual", prepare: false };
  }

  return null;
}

const trackedOrderSchema = z.object({
  order_id: z.string(),
  status: z.string(),
  total: z.number(),
  delivery_eta_minutes: z.number(),

  items: z.array(
    z.object({
      dish_id: z.string(),
      dish_name: z.string(),
      quantity: z.number().int().min(1).max(100),
    }),
  ),
});

interface ActionResult {
  text: string;
  pending: PendingApproval | null;
}

function answer(text: string): ActionResult {
  return { text, pending: null };
}

async function prepareDish(
  dishId: string,
  quantity: number,
  executor: McpExecutor,
  emit: EmitEvent,
): Promise<ActionResult> {
  const current = await executor.call("view_cart");

  if (!current.ok) return answer(current.message);

  const cart = cartOutputSchema.parse(current.data);

  if (cart.items.length > 0) {
    return answer(
      "Your cart already contains items. Would you like to clear it before preparing your previous order?",
    );
  }

  const added = await executor.call("add_to_cart", {
    operation: "add",
    dish_id: dishId,
    quantity,
  });

  if (!added.ok) {
    return answer(
      "I could not add your previous dish under your current restrictions. " +
      added.message,
    );
  }

  emit({ type: "cart", cart: added.data });

  const result = await executor.call("preview_order");

  if (!result.ok) {
    return answer(
      "Your cart was updated, but I could not prepare a confirmation preview. " +
      result.message,
    );
  }

  const preview = previewOutputSchema.parse(result.data);
  const pending = createPending(preview);

  emitPreview(preview, pending, emit);

  return {
    text: describePreview(preview),
    pending,
  };
}

export async function processOrderAction(
  action: OrderAction,
  userId: string,
  lastOrderId: string | null,
  executor: McpExecutor,
  emit: EmitEvent,
): Promise<ActionResult> {
  if (action.kind === "usual") {
    const preferences = await getOrderPreferences(userId);
    const usual = preferences[0];

    if (!usual) {
      return answer(
        "You do not have any previous orders yet. What would you like to try?",
      );
    }

    if (!action.prepare) {
      const count = usual.order_count;

      return answer(
        `Your usual is ${usual.dish_name} from ${usual.restaurant_name}, ` +
        `ordered ${count} ${count === 1 ? "time" : "times"}. ` +
        "Say Order my usual to prepare a new cart for review.",
      );
    }

    return prepareDish(
      usual.dish_id,
      1,
      executor,
      emit,
    );
  }

  let orderId = action.orderId ?? lastOrderId;

  if (!orderId && action.kind === "track") {
    const history = await listOrders(userId);
    orderId = history.orders[0]?.order_id ?? null;
  }

  if (!orderId) {
    return answer("You do not have an order to track yet.");
  }

  const result = await executor.call("track_order", {
    order_id: orderId,
  });

  if (!result.ok) return answer(result.message);

  const order = trackedOrderSchema.parse(result.data);

  if (action.kind === "track") {
    return answer(
      `Your simulated order ${order.order_id} is currently ${order.status}.\n\n` +
      `Total: INR ${order.total}\n` +
      `Original estimated delivery: ${order.delivery_eta_minutes} minutes.\n\n` +
      "Check the order tracker for the latest status.",
    );
  }

  if (order.status === "CANCELLED") {
    return answer(
      "That order was cancelled. Please choose the dish you would like to order again.",
    );
  }

  if (order.items.length !== 1) {
    return answer(
      "This previous order contains multiple dishes. Please tell me which dishes you want to order again.",
    );
  }

  const item = order.items[0];

  return prepareDish(
    item.dish_id,
    item.quantity,
    executor,
    emit,
  );
}


