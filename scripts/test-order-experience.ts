import assert from "node:assert/strict";
import type { GenieEvent } from "../lib/agent/events";

const base =
  process.env.APP_BASE_URL ?? "http://localhost:3000";

async function request<T>(
  path: string,
  token?: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const response = await fetch(base + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined
      ? {}
      : { body: JSON.stringify(body) }),
  });

  const text = await response.text();

  assert.ok(
    response.ok,
    `${method} ${path}: ${response.status} ${text}`,
  );

  return JSON.parse(text) as T;
}

async function freshUser() {
  const result = await request<{ token: string }>(
    "/api/eval/token",
    undefined,
    "POST",
    {
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 1500,
    },
  );

  return result.token;
}

async function chat(token: string, message: string) {
  const response = await fetch(base + "/api/chat", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ message }),
    signal: AbortSignal.timeout(120000),
  });

  assert.ok(response.ok);

  const text = await response.text();

  const events = text
    .split(/\r?\n\r?\n/)
    .filter(frame => frame.startsWith("data:"))
    .map(frame =>
      JSON.parse(frame.slice(5).trim()) as GenieEvent,
    );

  assert.ok(events.some(event => event.type === "done"));
  assert.ok(
    !events.some(event => event.type === "error"),
    "Unexpected chat error",
  );

  const metrics = events.find(event => event.type === "metrics");

  return {
    events,
    metrics,
    text: events
      .filter(event => event.type === "text_delta")
      .map(event => event.delta)
      .join(""),
  };
}

async function observeTracking(
  token: string,
  orderId: string,
) {
  const statuses: string[] = [];
  const deadline = Date.now() + 65000;

  while (Date.now() < deadline && statuses.length < 2) {
    const response = await fetch(
      base + `/api/orders/stream?order_id=${encodeURIComponent(orderId)}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(
          Math.max(1, deadline - Date.now()),
        ),
      },
    );

    assert.equal(response.status, 200);
    assert.match(
      response.headers.get("content-type") ?? "",
      /text\/event-stream/,
    );

    assert.ok(response.body);

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let terminal = false;

    try {
      while (statuses.length < 2 && !terminal) {
        const result = await reader.read();
        if (result.done) break;

        buffer += decoder.decode(result.value, {
          stream: true,
        });

        const frames = buffer.split(/\r?\n\r?\n/);
        buffer = frames.pop() ?? "";

        for (const frame of frames) {
          if (!frame.startsWith("data:")) continue;

          const event = JSON.parse(
            frame.slice(5).trim(),
          );

          if (event.type === "error") {
            throw new Error(event.message);
          }

          if (event.type === "end") {
            terminal = event.terminal;
          }

          if (event.type === "order") {
            assert.equal(event.order.order_id, orderId);

            const status = event.order.status;

            if (statuses.at(-1) !== status) {
              statuses.push(status);
              console.log("LIVE STATUS:", status);
            }
          }
        }
      }
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }

    if (terminal) break;
  }

  assert.ok(
    statuses.length >= 2,
    "Expected a live status transition",
  );
}

interface Dish {
  id: string;
  name: string;
  allergens: string[];
  orderable: boolean;
}

interface Cart {
  items: { id: string; quantity: number }[];
  total: number;
}

async function main() {
  const token = await freshUser();
  const other = await freshUser();

  const search = await request<{
    restaurants: { dishes: Dish[] }[];
  }>("/api/restaurants/search", token, "POST", {

    limit: 10,
    dishes_per_restaurant: 5,
    max_price: 1000,
  });

  const dish = search.restaurants
    .flatMap(restaurant => restaurant.dishes)
    .find(item =>

      item.orderable &&
      item.allergens.length > 0,
    );

  assert.ok(dish, "Expected a suitable test dish");

  await request("/api/cart", token, "POST", {
    operation: "add",
    dish_id: dish.id,
    quantity: 1,
  });

  const checkout = await chat(token, "Checkout");

  assert.ok(checkout.events.some(e => e.type === "preview"));

  const placement = await chat(token, "yes");

  const event = placement.events.find(e => e.type === "order");

  assert.ok(event, "Expected a placed order");

  const orderId = event.order_id;

  console.log("PASS: Test order placed after explicit approval");

  await observeTracking(token, orderId);

  console.log("PASS: SSE receives actual order status updates");

  const unauthenticated = await fetch(
    base + `/api/orders/stream?order_id=${orderId}`,
  );

  assert.equal(unauthenticated.status, 401);

  const crossUser = await fetch(
    base + `/api/orders/stream?order_id=${orderId}`,
    {
      headers: { Authorization: `Bearer ${other}` },
    },
  );

  assert.equal(crossUser.status, 404);

  console.log("PASS: Tracking stream enforces authentication and ownership");

  const tracked = await chat(token, `Track order ${orderId}`);

  assert.equal(tracked.metrics?.provider, "none");
  assert.equal(tracked.metrics?.tool_calls, 1);

  console.log("PASS: Deterministic tracking uses zero LLM tokens");

  const memory = await request<{
    preferences: { dish_id: string }[];
  }>("/api/preferences/memory", token);

  assert.equal(memory.preferences[0]?.dish_id, dish.id);

  const isolated = await request<{
    preferences: unknown[];
  }>("/api/preferences/memory", other);

  assert.equal(isolated.preferences.length, 0);

  console.log("PASS: Preference memory is derived from isolated order history");

  const usual = await chat(token, "What is my usual?");

  assert.equal(usual.metrics?.provider, "none");
  assert.ok(usual.text.includes(dish.name));

  const before = await request<Cart>("/api/cart", token);

  assert.equal(before.items.length, 0);

  console.log("PASS: Remembered preference does not mutate the cart");

  const repeat = await chat(token, "Order my usual");

  assert.equal(repeat.metrics?.provider, "none");
  assert.ok(repeat.events.some(e => e.type === "preview"));

  const cart = await request<Cart>("/api/cart", token);

  assert.equal(cart.items[0]?.id, dish.id);
  assert.equal(cart.items[0]?.quantity, 1);

  console.log("PASS: Usual meal creates a fresh confirmation preview");

  await request("/api/cart", token, "POST", {
    operation: "clear",
  });

  const reordered = await chat(token, `Reorder order ${orderId}`);

  assert.equal(reordered.metrics?.provider, "none");
  assert.ok(reordered.events.some(e => e.type === "preview"));

  const history = await request<{ orders: unknown[] }>(
    "/api/orders",
    token,
  );

  assert.equal(history.orders.length, 1);

  console.log("PASS: Reorder prepares cart without placing another order");

  await request("/api/cart", token, "POST", {
    operation: "clear",
  });

  await request("/api/profile", token, "PATCH", {
    allergens: [dish.allergens[0]],
  });

  const blocked = await chat(token, "Order my usual");

  assert.ok(!blocked.events.some(e => e.type === "preview"));

  const safeCart = await request<Cart>("/api/cart", token);

  assert.equal(safeCart.items.length, 0);

  console.log("PASS: Changed allergen restriction blocks unsafe repeat order");

  console.log("\nAll intelligent ordering integration checks passed");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

