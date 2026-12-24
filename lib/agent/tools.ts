import { tool } from "ai";
import { z } from "zod";

import {
  searchSchema,
  menuSchema,
  cartMutationSchema,
  orderIdSchema,
  type OrderConstraints,
} from "@/lib/schemas/commerce";

import {
  dishOutputSchema,
  searchOutputSchema,
  menuOutputSchema,
  cartOutputSchema,
  previewOutputSchema,
  trackOutputSchema,
  cancelOutputSchema,
} from "@/lib/mcp/schemas";

import { strengthenConstraints, isDelegatedOrder } from "./constraints";
import type { McpExecutor } from "./mcp-executor";
import type { EmitEvent } from "./events";

export type CartSnapshot = z.infer<
  typeof cartOutputSchema
>;

export type OrderPreview = z.infer<
  typeof previewOutputSchema
>;

function compactDish(
  dish: z.infer<typeof dishOutputSchema>
) {
  return {
    id: dish.id,
    name: dish.name,
    restaurant_id: dish.restaurant_id,
    price: dish.price,
    rating: dish.rating,
    veg_type: dish.veg_type,
    jain_friendly: dish.jain_friendly,
    spice_level: dish.spice_level,
    allergens: dish.allergens,
    orderable: dish.orderable,
    delivery_eta_minutes:
      dish.delivery_eta_minutes,
  };
}

export function compactCart(cart: CartSnapshot) {
  return {
    items: cart.items.map((item) => ({
      ...compactDish(item),
      restaurant_name: item.restaurant_name,
      quantity: item.quantity,
      line_total: item.line_total,
    })),
    total: cart.total,
    delivery_eta_minutes:
      cart.delivery_eta_minutes,
    default_budget: cart.default_budget,
    over_default_budget:
      cart.over_default_budget,
    requires_high_value_confirmation:
      cart.requires_high_value_confirmation,
    constraints: cart.constraints,
    violations: cart.violations,
  };
}

export function createAgentTools(
  executor: McpExecutor,
  required: OrderConstraints,
  message: string,
  emit: EmitEvent
) {
  let preview: OrderPreview | null = null;
  let cartChanged = false;
  let candidateDishes: z.infer<typeof dishOutputSchema>[] = [];

  let queue = Promise.resolve();

  function serialize<T>(
    work: () => Promise<T>
  ): Promise<T> {
    const task = queue.then(work);

    queue = task.then(
      () => {},
      () => {}
    );

    return task;
  }

  async function preparePreview() {
    const result = await executor.call(
      "preview_order"
    );

    if (!result.ok) {
      return result;
    }

    preview = previewOutputSchema.parse(
      result.data
    );

    return {
      ok: true as const,
      cart: compactCart(preview.cart),
      requires_user_confirmation: true,
      requires_budget_confirmation:
        preview.requires_budget_confirmation,
      requires_high_value_confirmation:
        preview.requires_high_value_confirmation,
    };
  }

  async function tryDelegatedSelection() {
    if (
      cartChanged ||
      preview ||
      !isDelegatedOrder(message, required) ||
      candidateDishes.length === 0
    ) {
      return null;
    }

    const current = await executor.call(
      "view_cart"
    );

    if (!current.ok) {
      return null;
    }

    const existing = cartOutputSchema.parse(
      current.data
    );

    if (existing.items.length !== 0) {
      return null;
    }

    const mild =
      /\b(?:mild|less spicy|not spicy|non-spicy)\b/i.test(
        message
      );

    const spicy =
      !mild &&
      /\bspicy\b/i.test(message);

    const matching = candidateDishes.filter(
      (dish) => {
        if (!dish.orderable) {
          return false;
        }

        if (
          required.max_total !== undefined &&
          dish.price > required.max_total
        ) {
          return false;
        }

        if (
          required.max_eta_minutes !== undefined &&
          dish.delivery_eta_minutes >
            required.max_eta_minutes
        ) {
          return false;
        }

        if (
          required.exclude_allergens?.some(
            (allergen) =>
              dish.allergens.includes(allergen)
          )
        ) {
          return false;
        }

        if (
          required.diet === "jain" &&
          (!dish.jain_friendly ||
            dish.veg_type !== "veg")
        ) {
          return false;
        }

        if (
          required.diet === "veg" &&
          dish.veg_type !== "veg"
        ) {
          return false;
        }

        if (spicy && dish.spice_level < 3) {
          return false;
        }

        if (mild && dish.spice_level > 2) {
          return false;
        }

        return true;
      }
    );

    matching.sort(
      (a, b) =>
        b.rating - a.rating ||
        a.delivery_eta_minutes -
          b.delivery_eta_minutes ||
        a.price - b.price
    );

    const choice = matching[0];

    if (!choice) {
      return null;
    }

    const result = await executor.call(
      "add_to_cart",
      {
        operation: "add",
        dish_id: choice.id,
        quantity: 1,
        constraints: required,
      }
    );

    if (!result.ok) {
      return null;
    }

    const cart = cartOutputSchema.parse(
      result.data
    );

    cartChanged = true;
    preview = null;

    emit({
      type: "cart",
      cart,
    });

    return choice;
  }

  const tools = {
    search_restaurants: tool({
      description:
        "Search for restaurants and dishes respecting the user's " +
        "diet, allergens, price, spice, quantity and ETA. " +
        "Use the actual requested dish name when relevant.",

      inputSchema: searchSchema,

      execute: async (args) =>
        serialize(async () => {
          const input = strengthenConstraints(
            args,
            required
          );

          const result = await executor.call(
            "search_restaurants",
            {
              ...input,
              limit: Math.min(
                input.limit ?? 4,
                4
              ),
              dishes_per_restaurant: Math.min(
                input.dishes_per_restaurant ?? 4,
                4
              ),
            }
          );

          if (!result.ok) {
            return result;
          }

          const data = searchOutputSchema.parse(
            result.data
          );

          candidateDishes = data.restaurants.flatMap(
            (restaurant) => restaurant.dishes
          );

          return {
            ok: true,
            restaurants: data.restaurants.map(
              (restaurant) => ({
                id: restaurant.id,
                name: restaurant.name,
                cuisine: restaurant.cuisine,
                rating: restaurant.rating,
                is_open: restaurant.is_open,
                matching_dish_count:
                  restaurant.matching_dish_count,
                dishes: restaurant.dishes.map(
                  compactDish
                ),
              })
            ),
            unverified_allergens:
              data.unverified_allergens ?? [],
          };
        }),
    }),

    get_menu: tool({
      description:
        "Get matching menu items from a restaurant. " +
        "Use filters to find appropriate dishes.",

      inputSchema: menuSchema,

      execute: async (args) =>
        serialize(async () => {
          const input = strengthenConstraints(
            args,
            required
          );

          const result = await executor.call(
            "get_menu",
            input
          );

          if (!result.ok) {
            return result;
          }

          const data = menuOutputSchema.parse(
            result.data
          );

          return {
            ok: true,
            restaurant: {
              id: data.restaurant.id,
              name: data.restaurant.name,
              is_open: data.restaurant.is_open,
            },
            dishes: data.dishes
              .slice(0, 15)
              .map(compactDish),
            matching_dishes:
              data.matching_dishes,
          };
        }),
    }),

    view_cart: tool({
      description:
        "Inspect the user's current cart before making edits.",

      inputSchema: z.object({}),

      execute: async () =>
        serialize(async () => {
          const result = await executor.call(
            "view_cart"
          );

          if (!result.ok) {
            return result;
          }

          const cart = cartOutputSchema.parse(
            result.data
          );

          emit({
            type: "cart",
            cart,
          });

          return {
            ok: true,
            cart: compactCart(cart),
          };
        }),
    }),

    add_to_cart: tool({
      description:
        "Modify the cart using verified dish IDs. " +
        "Operations: add, set, remove, replace and clear. " +
        "Respect all explicit user constraints.",

      inputSchema: cartMutationSchema,

      execute: async (args) =>
        serialize(async () => {
          const input = strengthenConstraints(
            args,
            required
          );

          const result = await executor.call(
            "add_to_cart",
            {
              ...input,
              constraints: strengthenConstraints(
                input.constraints ?? {},
                required
              ),
            }
          );

          if (!result.ok) {
            return result;
          }

          const cart = cartOutputSchema.parse(
            result.data
          );

          cartChanged = true;
          preview = null;

          emit({
            type: "cart",
            cart,
          });

          return {
            ok: true,
            cart: compactCart(cart),
          };
        }),
    }),

    preview_order: tool({
      description:
        "Request a verified order preview. " +
        "This never places an order.",

      inputSchema: z.object({}),

      execute: async () =>
        serialize(preparePreview),
    }),

    track_order: tool({
      description:
        "Track an order belonging to the current user.",

      inputSchema: orderIdSchema,

      execute: async (args) =>
        serialize(async () => {
          const result = await executor.call(
            "track_order",
            args
          );

          if (!result.ok) {
            return result;
          }

          const order = trackOutputSchema.parse(
            result.data
          );

          emit({
            type: "order",
            order_id: order.order_id,
            status: order.status,
          });

          return {
            ok: true,
            order_id: order.order_id,
            status: order.status,
            total: order.total,
            delivery_eta_minutes:
              order.delivery_eta_minutes,
            events: order.events.map((event) => ({
              status: event.status,
            })),
          };
        }),
    }),

    cancel_order: tool({
      description:
        "Cancel an order only when the user explicitly requests cancellation.",

      inputSchema: orderIdSchema,

      execute: async (args) =>
        serialize(async () => {
          if (
            !/^(?:please\s+)?cancel\b/i.test(
              message.trim()
            )
          ) {
            return {
              ok: false,
              code: "CANCELLATION_APPROVAL_REQUIRED",
              message:
                "Ask the user to explicitly request cancellation.",
            };
          }

          const result = await executor.call(
            "cancel_order",
            args
          );

          if (!result.ok) {
            return result;
          }

          const order = cancelOutputSchema.parse(
            result.data
          );

          emit({
            type: "order",
            order_id: order.order_id,
            status: order.status,
          });

          return {
            ok: true,
            order_id: order.order_id,
            status: order.status,
          };
        }),
    }),
  };

  return {
    tools,
    getPreview: () => preview,
    hasCartChanged: () => cartChanged,
    preparePreview,
    tryDelegatedSelection,
  };
}


