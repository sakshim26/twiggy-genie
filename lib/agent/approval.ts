import {
  cartOutputSchema,
  previewOutputSchema,
  placeOutputSchema,
} from "@/lib/mcp/schemas";

import type { PendingApproval } from "./state";
import type { OrderPreview } from "./tools";
import type { McpExecutor } from "./mcp-executor";
import type { EmitEvent } from "./events";

function normalizeConfirmation(message: string): string {
  return message
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/[.!।]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function isApproval(
  message: string
): boolean {
  return new Set([
    "yes",
    "yes please",
    "confirm",
    "confirm order",
    "confirm the order",
    "place order",
    "place the order",
    "yes place the order",
    "yes, place the order",
    "go ahead",
    "haan",
    "han",
    "ha",
    "order kar do",
    "confirm kar do",
    "haan kar do",
    "haan order kar do",
    "haan, order kar do",
    "हाँ",
    "हां",
    "जी हाँ",
    "जी हां",
    "हाँ कर दो",
    "हां कर दो",
    "ऑर्डर कर दो",
    "हाँ ऑर्डर कर दो",
    "हाँ, ऑर्डर कर दो",
    "कन्फर्म कर दो",
  ]).has(normalizeConfirmation(message));
}

export function isDecline(
  message: string
): boolean {
  return new Set([
    "no",
    "no thanks",
    "no, thanks",
    "not now",
    "don't order",
    "do not order",
    "nahi",
    "nahin",
    "order mat karo",
    "nahi karna",
    "नहीं",
    "नही",
    "अभी नहीं",
    "ऑर्डर मत करो",
    "मत करो",
  ]).has(normalizeConfirmation(message));
}


export function createPending(
  preview: OrderPreview
): PendingApproval {
  return {
    confirmation_id: preview.confirmation_id,
    expires_at: preview.expires_at,
    cart_version: preview.cart.version,
    total: preview.cart.total,
    stage: "approval",
    requires_budget_confirmation:
      preview.requires_budget_confirmation,
    requires_high_value_confirmation:
      preview.requires_high_value_confirmation,
  };
}

export function emitPreview(
  preview: OrderPreview,
  pending: PendingApproval,
  emit: EmitEvent
) {
  emit({
    type: "cart",
    cart: preview.cart,
  });

  emit({
    type: "preview",
    total: pending.total,
    stage: pending.stage,
    requires_budget_confirmation:
      pending.requires_budget_confirmation,
    requires_high_value_confirmation:
      pending.requires_high_value_confirmation,
  });
}

export function describePreview(
  preview: OrderPreview
): string {
  const lines = preview.cart.items.map(
    (item) =>
      `${item.quantity} x ${item.name} - INR ${item.line_total}`
  );

  return [
    "Your order preview:",
    ...lines,
    `Total: INR ${preview.cart.total}`,
    `Estimated delivery: ${preview.cart.delivery_eta_minutes} minutes`,
    "Would you like me to place this order? Reply yes to confirm.",
  ].join("\n");
}

export async function processApproval(
  pending: PendingApproval,
  executor: McpExecutor,
  emit: EmitEvent
): Promise<{
  text: string;
  pending: PendingApproval | null;
  orderId: string | null;
}> {
  const expired =
    !Number.isFinite(Date.parse(pending.expires_at)) ||
    Date.parse(pending.expires_at) <= Date.now();

  if (expired) {
    return {
      text:
        "Your order preview has expired. Please request a fresh checkout preview before confirming.",
      pending: null,
      orderId: null,
    };
  }

  const current = await executor.call(
    "view_cart"
  );

  if (!current.ok) {
    return {
      text: current.message,
      pending: null,
      orderId: null,
    };
  }

  const cart = cartOutputSchema.parse(
    current.data
  );

  if (
    cart.version !== pending.cart_version ||
    cart.total !== pending.total
  ) {
    return {
      text:
        "Your cart has changed. Please review a fresh preview before confirming.",
      pending: null,
      orderId: null,
    };
  }

  const needsExtra =
    pending.requires_budget_confirmation ||
    pending.requires_high_value_confirmation;

  if (
    pending.stage === "approval" &&
    needsExtra
  ) {
    const next = {
      ...pending,
      stage: "additional_approval" as const,
    };

    emit({
      type: "preview",
      total: next.total,
      stage: next.stage,
      requires_budget_confirmation:
        next.requires_budget_confirmation,
      requires_high_value_confirmation:
        next.requires_high_value_confirmation,
    });

    return {
      text:
        `Your order total is INR ${next.total}. ` +
        (
          next.requires_high_value_confirmation
            ? "This exceeds INR 2,000. "
            : ""
        ) +
        (
          next.requires_budget_confirmation
            ? "It also exceeds your default budget. "
            : ""
        ) +
        "Please confirm again by replying yes.",
      pending: next,
      orderId: null,
    };
  }

  let confirmationId =
    pending.confirmation_id;

  if (needsExtra) {
    const acknowledged = await executor.call(
      "preview_order",
      {
        confirmation_id:
          pending.confirmation_id,
        acknowledge_budget:
          pending.requires_budget_confirmation,
        acknowledge_high_value:
          pending.requires_high_value_confirmation,
      }
    );

    if (!acknowledged.ok) {
      return {
        text: acknowledged.message,
        pending: null,
        orderId: null,
      };
    }

    const preview = previewOutputSchema.parse(
      acknowledged.data
    );

    if (
      preview.cart.version !== pending.cart_version ||
      preview.cart.total !== pending.total ||
      preview.requires_budget_confirmation ||
      preview.requires_high_value_confirmation
    ) {
      return {
        text:
          "The order preview changed or still requires approval. Please review it again.",
        pending: null,
        orderId: null,
      };
    }

    confirmationId = preview.confirmation_id;
  }

  const result = await executor.call(
    "place_order",
    {
      confirmation_id: confirmationId,
    }
  );

  if (!result.ok) {
    return {
      text:
        `${result.message} No successful placement was confirmed. ` +
        "Check your orders before attempting again.",
      pending: null,
      orderId: null,
    };
  }

  const order = placeOutputSchema.parse(
    result.data
  );

  emit({
    type: "order",
    order_id: order.order_id,
    status: order.status,
  });

  const freshCart = await executor.call(
    "view_cart"
  );

  if (freshCart.ok) {
    emit({
      type: "cart",
      cart: freshCart.data,
    });
  }

  return {
    text:
      `Your simulated order has been placed successfully! ` +
      `Order ID: ${order.order_id}. ` +
      `Total: INR ${order.total}. ` +
      `Estimated delivery: ${order.delivery_eta_minutes} minutes.`,
    pending: null,
    orderId: order.order_id,
  };
}

