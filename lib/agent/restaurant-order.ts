import {
  searchOutputSchema,
  cartOutputSchema,
} from "@/lib/mcp/schemas";

import type { McpExecutor } from "./mcp-executor";
import type { EmitEvent } from "./events";
import type { PendingApproval } from "./state";

import { processFastPath } from "./fast-paths";

export function parseDelegatedRestaurant(
  message: string
): string | null {
  const text = message
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim();

  const match = text.match(
    /^(?:please\s+)?(?:order(?:\s+me)?|get\s+me|give\s+me)(?:\s+(?:something|anything))?\s+from\s+(.+?)(?:,\s*|\s+)(?:whatever\s+(?:they|you)\s+recommend|anything\s+(?:they|you)\s+recommend|choose\s+for\s+me|surprise\s+me)(?:\s+please)?[.!?]*$/i
  );

  return match?.[1].trim() || null;
}

function normalizeName(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export async function processRestaurantOrder(
  name: string,
  city: string,
  executor: McpExecutor,
  emit: EmitEvent
): Promise<{
  text: string;
  pending: PendingApproval | null;
}> {
  const result = await executor.call(
    "search_restaurants",
    {
      query: name,
      limit: 10,
      dishes_per_restaurant: 5,
    }
  );

  if (!result.ok) {
    return {
      text: "I could not verify that restaurant right now. Please try again.",
      pending: null,
    };
  }

  const data = searchOutputSchema.parse(result.data);

  const restaurants = data.restaurants.filter(
    (restaurant) =>
      normalizeName(restaurant.name) ===
        normalizeName(name) &&
      normalizeName(restaurant.city) ===
        normalizeName(city) &&
      restaurant.is_open
  );

  if (restaurants.length !== 1) {
    return {
      text:
        restaurants.length > 1
          ? `I found multiple restaurants named ${name}. Which location did you mean?`
          : `I could not find an open restaurant named ${name} with eligible menu items in ${city}. I will not substitute another restaurant without your permission. Would you like me to search for an alternative?`,
      pending: null,
    };
  }

  const restaurant = restaurants[0];

  const candidates = restaurant.dishes
    .filter(
      (dish) =>
        dish.orderable &&
        dish.restaurant_id === restaurant.id
    )
    .sort(
      (a, b) =>
        b.rating - a.rating ||
        a.delivery_eta_minutes -
          b.delivery_eta_minutes ||
        a.price - b.price
    );

  const choice = candidates[0];

  if (!choice) {
    return {
      text: `No eligible dishes are available at ${restaurant.name} for your preferences. Would you like an alternative?`,
      pending: null,
    };
  }

  const current = await executor.call("view_cart");

  if (!current.ok) {
    return {
      text: current.message,
      pending: null,
    };
  }

  const cart = cartOutputSchema.parse(current.data);

  if (cart.items.length > 0) {
    return {
      text:
        "Your cart already contains items. Would you like to keep them or clear the cart before ordering from this restaurant?",
      pending: null,
    };
  }

  const addition = await executor.call(
    "add_to_cart",
    {
      operation: "add",
      dish_id: choice.id,
      quantity: 1,
    }
  );

  if (!addition.ok) {
    return {
      text: addition.message,
      pending: null,
    };
  }

  emit({
    type: "cart",
    cart: addition.data,
  });

  return processFastPath(
    "checkout",
    executor,
    emit
  );
}
