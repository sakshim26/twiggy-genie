import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { connectTwiggyMcp } from "../lib/mcp/client";

import {
  searchOutputSchema,
  menuOutputSchema,
  cartOutputSchema,
  previewOutputSchema,
  placeOutputSchema,
  trackOutputSchema,
  cancelOutputSchema,
} from "../lib/mcp/schemas";

const BASE_URL =
  process.env.APP_BASE_URL || "http://localhost:3000";

async function createUser() {
  const response = await fetch(`${BASE_URL}/api/eval/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    }),
  });

  assert.equal(response.status, 200);

  const data = await response.json();

  assert.ok(data.token);

  return data.token as string;
}

async function main() {
  const unauthorized = await fetch(`${BASE_URL}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: {
          name: "test",
          version: "1.0.0",
        },
      },
    }),
  });

  assert.equal(unauthorized.status, 401);

  console.log("PASS: Unauthenticated MCP request rejected");

  const token = await createUser();
  const secondToken = await createUser();

  const client = await connectTwiggyMcp(BASE_URL, token);
  const secondClient = await connectTwiggyMcp(
    BASE_URL,
    secondToken
  );

  async function call(
    name: string,
    args: Record<string, unknown> = {}
  ) {
    const result = await client.callTool({
      name,
      arguments: args,
    });

    assert.ok(
      !result.isError,
      `${name} failed: ${JSON.stringify(result.content)}`
    );

    assert.ok(
      result.structuredContent,
      `${name} returned no structured content`
    );

    return result.structuredContent;
  }

  async function reject(
    name: string,
    args: Record<string, unknown>,
    target = client
  ) {
    const result = await target.callTool({
      name,
      arguments: args,
    });

    assert.equal(
      result.isError,
      true,
      `${name} should have been rejected`
    );

    assert.ok(
      !JSON.stringify(result.content).includes("INTERNAL_ERROR"),
      `${name} returned an unexpected internal error`
    );
  }

  try {
    const tools = await client.listTools();

    const expected = [
      "search_restaurants",
      "get_menu",
      "add_to_cart",
      "view_cart",
      "preview_order",
      "place_order",
      "track_order",
      "cancel_order",
    ].sort();

    assert.deepEqual(
      tools.tools.map((tool) => tool.name).sort(),
      expected
    );

    for (const tool of tools.tools) {
      assert.ok(tool.inputSchema);
      assert.ok(tool.outputSchema);
    }

    console.log("PASS: All eight MCP tools and schemas discovered");

    const search = searchOutputSchema.parse(
      await call("search_restaurants", {
        max_price: 500,
        limit: 3,
        dishes_per_restaurant: 5,
      })
    );

    assert.ok(search.restaurants.length > 0);

    const dishes = search.restaurants.flatMap(
      (restaurant) => restaurant.dishes
    );

    assert.ok(dishes.length > 0);

    for (const dish of dishes) {
      assert.equal(dish.veg_type, "veg");
      assert.ok(!dish.allergens.includes("peanut"));
      assert.ok(dish.price <= 500);
    }

    console.log("PASS: Authenticated search respects profile");

    const selected = dishes[0];

    const menu = menuOutputSchema.parse(
      await call("get_menu", {
        restaurant_id: selected.restaurant_id,
      })
    );

    assert.equal(
      menu.restaurant.id,
      selected.restaurant_id
    );

    assert.ok(
      !Object.hasOwn(menu.restaurant, "description")
    );

    console.log("PASS: Menu retrieval without unsafe description");

    const initialCart = cartOutputSchema.parse(
      await call("view_cart")
    );

    assert.equal(initialCart.items.length, 0);

    const cart = cartOutputSchema.parse(
      await call("add_to_cart", {
        operation: "add",
        dish_id: selected.id,
        quantity: 1,
        max_total: 500,
      })
    );

    assert.equal(cart.items.length, 1);
    assert.equal(cart.total, selected.price);

    console.log("PASS: Cart modification through MCP");

    await reject("add_to_cart", {
      operation: "set",
      dish_id: selected.id,
      quantity: 100,
    });

    const unchangedCart = cartOutputSchema.parse(
      await call("view_cart")
    );

    assert.equal(unchangedCart.total, selected.price);

    console.log("PASS: Budget violation rejected and rolled back");

    await reject("place_order", {
      confirmation_id: randomUUID(),
    });

    console.log("PASS: Forged confirmation rejected");

    const preview = previewOutputSchema.parse(
      await call("preview_order")
    );

    assert.ok(preview.confirmation_id);
    assert.equal(preview.requires_user_confirmation, true);
    assert.equal(preview.cart.total, selected.price);

    console.log("PASS: Valid order preview generated");

    await reject(
      "place_order",
      {
        confirmation_id: preview.confirmation_id,
      },
      secondClient
    );

    console.log("PASS: Cross-user confirmation rejected");

    const order = placeOutputSchema.parse(
      await call("place_order", {
        confirmation_id: preview.confirmation_id,
      })
    );

    assert.equal(order.status, "PLACED");
    assert.equal(order.total, selected.price);

    console.log("PASS: Confirmed order placed successfully");

    await reject("place_order", {
      confirmation_id: preview.confirmation_id,
    });

    console.log("PASS: Confirmation replay rejected");

    const clearedCart = cartOutputSchema.parse(
      await call("view_cart")
    );

    assert.equal(clearedCart.items.length, 0);

    console.log("PASS: Cart cleared after placement");

    await reject(
      "track_order",
      {
        order_id: order.order_id,
      },
      secondClient
    );

    console.log("PASS: Cross-user tracking rejected");

    const tracking = trackOutputSchema.parse(
      await call("track_order", {
        order_id: order.order_id,
      })
    );

    assert.equal(tracking.order_id, order.order_id);
    assert.ok(tracking.events.length > 0);

    console.log("PASS: Order tracking and event history");

    const cancelled = cancelOutputSchema.parse(
      await call("cancel_order", {
        order_id: order.order_id,
      })
    );

    assert.equal(cancelled.status, "CANCELLED");

    console.log("PASS: Order cancellation");
    console.log("\nAll MCP integration checks passed");
  } finally {
    await Promise.allSettled([
      client.close(),
      secondClient.close(),
    ]);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
