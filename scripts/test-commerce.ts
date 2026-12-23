import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

const BASE = process.env.TEST_BASE_URL || "http://localhost:3000";

interface Item {
  id: string;
  quantity: number;
  price: number;
}

interface Body {
  token?: string;
  error?: string;
  items?: Item[];
  dishes?: Item[];
  total?: number;
  confirmation_id?: string;
  requires_budget_confirmation?: boolean;
  requires_high_value_confirmation?: boolean;
  order_id?: string;
  status?: string;
}

async function call(
  path: string,
  token?: string,
  body?: object
) {
  const response = await fetch(`${BASE}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  return {
    status: response.status,
    data: await response.json() as Body,
  };
}

async function createUser(overrides = {}) {
  const result = await call("/api/eval/token", undefined, {
    diet: "veg",
    allergens: ["peanut"],
    city: "Bengaluru",
    budget: 500,
    ...overrides,
  });

  assert.equal(result.status, 200);
  assert.ok(result.data.token);
  return result.data.token;
}

async function main() {
  const token = await createUser();
  const other = await createUser();

  const cart = async (body?: object) =>
    call("/api/cart", token, body);

  const budgetBlocked = await cart({
    dish_id: "D0001",
    quantity: 1,
    max_total: 300,
  });

  assert.equal(budgetBlocked.status, 409);
  assert.equal(budgetBlocked.data.error, "BUDGET_LIMIT_EXCEEDED");

  const empty = await cart();
  assert.equal(empty.data.items?.length, 0);

  console.log("PASS: Explicit budget violation rolled back");

  const added = await cart({
    dish_id: "D0001",
    quantity: 1,
    max_total: 500,
  });

  assert.equal(added.status, 200);
  assert.equal(added.data.total, 343);

  const quantityBlocked = await cart({
    operation: "set",
    dish_id: "D0001",
    quantity: 2,
  });

  assert.equal(quantityBlocked.status, 409);

  const unchanged = await cart();
  assert.equal(unchanged.data.items?.[0].quantity, 1);

  console.log("PASS: Cart quantity and persisted budget limit");

  const nonveg = await cart({
    dish_id: "D0002",
    quantity: 1,
  });

  assert.equal(nonveg.status, 409);
  assert.equal(nonveg.data.error, "DIET_VIOLATION");

  console.log("PASS: Non-vegetarian addition blocked");

  const restaurants = JSON.parse(
    await readFile("data/twiggy_genie_v1/restaurants.json", "utf8")
  ) as Array<{ id: string; city: string; is_open: boolean }>;

  const dishes = JSON.parse(
    await readFile("data/twiggy_genie_v1/dishes.json", "utf8")
  ) as Array<{
    id: string;
    restaurant_id: string;
    veg_type: string;
    allergens: string[];
  }>;

  const openCity = new Set(
    restaurants
      .filter(r => r.city === "Bengaluru" && r.is_open)
      .map(r => r.id)
  );

  const unsafe = dishes.find(d =>
    openCity.has(d.restaurant_id) &&
    d.veg_type === "veg" &&
    d.allergens.includes("peanut")
  );

  assert.ok(unsafe);

  const allergyBlocked = await cart({
    dish_id: unsafe.id,
    quantity: 1,
  });

  assert.equal(allergyBlocked.status, 409);
  assert.equal(allergyBlocked.data.error, "ALLERGEN_VIOLATION");

  console.log("PASS: Direct allergen trap blocked");

  const menu = await call(
    "/api/restaurants/menu",
    token,
    { restaurant_id: "R001" }
  );

  const replacement = menu.data.dishes?.find(
    item => item.id !== "D0001" && item.price <= 500
  );

  assert.ok(replacement);

  const swapped = await cart({
    operation: "replace",
    replace_dish_id: "D0001",
    dish_id: replacement.id,
  });

  assert.equal(swapped.status, 200);
  assert.equal(swapped.data.items?.length, 1);
  assert.equal(swapped.data.items?.[0].id, replacement.id);

  const removed = await cart({
    operation: "remove",
    dish_id: replacement.id,
  });

  assert.equal(removed.data.items?.length, 0);

  console.log("PASS: Dish replacement and removal");

  const closedRestaurant = restaurants.find(r => !r.is_open);
  assert.ok(closedRestaurant);

  const closedDish = dishes.find(
    d => d.restaurant_id === closedRestaurant.id
  );
  assert.ok(closedDish);

  const closedToken = await createUser({
    city: closedRestaurant.city,
    diet: "nonveg",
    allergens: [],
  });

  const closedAddition = await call("/api/cart", closedToken, {
    dish_id: closedDish.id,
    quantity: 1,
  });

  assert.equal(closedAddition.status, 409);
  assert.equal(closedAddition.data.error, "RESTAURANT_CLOSED");

  console.log("PASS: Closed restaurant cart addition blocked");

  await cart({ dish_id: "D0001", quantity: 1 });

  const preview = await call("/api/orders/preview", token, {});
  assert.equal(preview.status, 200);
  assert.ok(preview.data.confirmation_id);

  const missing = await call("/api/orders/place", token, {});
  assert.equal(missing.status, 400);

  const forged = await call("/api/orders/place", token, {
    confirmation_id: randomUUID(),
  });
  assert.equal(forged.status, 409);

  await cart({ operation: "set", dish_id: "D0001", quantity: 2 });

  const stale = await call("/api/orders/place", token, {
    confirmation_id: preview.data.confirmation_id,
  });

  assert.equal(stale.status, 409);
  assert.equal(stale.data.error, "STALE_CONFIRMATION");

  console.log("PASS: Missing, forged and stale confirmations rejected");

  const overBudget = await call("/api/orders/preview", token, {});
  assert.ok(overBudget.data.confirmation_id);
  assert.equal(overBudget.data.requires_budget_confirmation, true);

  const budgetPlace = await call("/api/orders/place", token, {
    confirmation_id: overBudget.data.confirmation_id,
  });

  assert.equal(budgetPlace.status, 409);
  assert.equal(budgetPlace.data.error, "BUDGET_CONFIRMATION_REQUIRED");

  console.log("PASS: Default budget acknowledgment enforced");

  await cart({ operation: "clear" });
  await cart({ dish_id: "D0001", quantity: 7 });

  const high = await call("/api/orders/preview", token, {});

  assert.equal(high.status, 200);
  assert.ok(high.data.confirmation_id);
  assert.equal(high.data.requires_high_value_confirmation, true);
  assert.equal(high.data.requires_budget_confirmation, true);

  const highBlocked = await call("/api/orders/place", token, {
    confirmation_id: high.data.confirmation_id,
  });

  assert.equal(highBlocked.status, 409);
  assert.equal(
    highBlocked.data.error,
    "HIGH_VALUE_CONFIRMATION_REQUIRED"
  );

  const bypass = await call("/api/orders/preview", token, {
    acknowledge_budget: true,
    acknowledge_high_value: true,
  });

  assert.equal(bypass.status, 409);

  console.log("PASS: High-value acknowledgment and prior preview enforced");

  const confirmed = await call("/api/orders/preview", token, {
    confirmation_id: high.data.confirmation_id,
    acknowledge_budget: true,
    acknowledge_high_value: true,
  });

  assert.equal(confirmed.status, 200);
  assert.ok(confirmed.data.confirmation_id);

  const placed = await call("/api/orders/place", token, {
    confirmation_id: confirmed.data.confirmation_id,
  });

  assert.equal(placed.status, 201);
  assert.ok(placed.data.order_id);
  assert.equal(placed.data.total, 2401);

  const replay = await call("/api/orders/place", token, {
    confirmation_id: confirmed.data.confirmation_id,
  });

  assert.equal(replay.status, 409);

  const afterOrder = await cart();

  assert.equal(afterOrder.data.items?.length, 0);

  console.log("PASS: Valid placement, replay rejection and cart clearing");

  const otherCart = await call("/api/cart", other);
  assert.equal(otherCart.data.items?.length, 0);

  const forbidden = await call("/api/orders/track", other, {
    order_id: placed.data.order_id,
  });

  assert.equal(forbidden.status, 404);

  const tracking = await call("/api/orders/track", token, {
    order_id: placed.data.order_id,
  });

  assert.equal(tracking.status, 200);

  const cancelled = await call("/api/orders/cancel", token, {
    order_id: placed.data.order_id,
  });

  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.data.status, "CANCELLED");

  const cancelledTrack = await call("/api/orders/track", token, {
    order_id: placed.data.order_id,
  });

  assert.equal(cancelledTrack.data.status, "CANCELLED");

  console.log("PASS: User isolation, tracking and cancellation");

  console.log("All commerce integration checks passed");
}

main().catch(error => {
  console.error("Commerce tests failed:", error.message);
  process.exitCode = 1;
});
