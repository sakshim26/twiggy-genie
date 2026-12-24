import { parseHinglishQuantity } from "./hinglish";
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

const numbers: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  twenty: 20,
};

function normalize(message: string) {
  return message
    .toLowerCase()
    .trim()
    .replace(/[.!?]+$/g, "")
    .replace(/\s+/g, " ");
}

export function parseQuantityChange(
  message: string
): number | null {
  const localizedQuantity = parseHinglishQuantity(message);

  if (localizedQuantity !== null) {
    return localizedQuantity;
  }

  const match = normalize(message).match(
    /^(?:please )?(?:make (?:it|that)|(?:set|change)(?: the)? quantity to) (\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty)(?: please)?$/
  );

  if (!match) {
    return null;
  }

  return /^\d+$/.test(match[1])
    ? Number(match[1])
    : numbers[match[1]];
}

export function isPreviewRequest(
  message: string
): boolean {
  return /^(?:please )?(?:checkout|check out|preview (?:my |the )?(?:cart|order)|(?:show(?: me)? |give(?: me)? )?(?:an? |the )?(?:order preview|cart preview)(?: for (?:my |the )?current cart)?)$/
    .test(normalize(message));
}

export async function processFastPath(
  message: string,
  executor: McpExecutor,
  emit: EmitEvent
): Promise<{
  text: string;
  pending: PendingApproval | null;
}> {
  const quantity = parseQuantityChange(
    message
  );

  if (quantity !== null) {
    if (
      !Number.isSafeInteger(quantity) ||
      quantity < 1 ||
      quantity > 100
    ) {
      return {
        text:
          "Please choose a quantity between 1 and 100.",
        pending: null,
      };
    }

    const current = await executor.call(
      "view_cart"
    );

    if (!current.ok) {
      return {
        text: current.message,
        pending: null,
      };
    }

    const cart = cartOutputSchema.parse(
      current.data
    );

    if (cart.items.length === 0) {
      return {
        text:
          "Which dish would you like me to add or change?",
        pending: null,
      };
    }

    if (cart.items.length > 1) {
      return {
        text:
          `Which cart item should I change to quantity ${quantity}?`,
        pending: null,
      };
    }

    const edited = await executor.call(
      "add_to_cart",
      {
        operation: "set",
        dish_id: cart.items[0].id,
        quantity,
      }
    );

    if (!edited.ok) {
      return {
        text: edited.message,
        pending: null,
      };
    }

    emit({
      type: "cart",
      cart: edited.data,
    });
  }

  const result = await executor.call(
    "preview_order"
  );

  if (!result.ok) {
    return {
      text: result.message,
      pending: null,
    };
  }

  const preview = previewOutputSchema.parse(
    result.data
  );

  const pending = createPending(preview);

  emitPreview(
    preview,
    pending,
    emit
  );

  return {
    text: describePreview(preview),
    pending,
  };
}

