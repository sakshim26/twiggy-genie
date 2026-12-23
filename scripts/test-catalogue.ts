import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const BASE = process.env.TEST_BASE_URL || "http://localhost:3000";

interface Dish {
  id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  allergens: string[];
  price: number;
  spice_level: number;
  orderable: boolean;
  prep_minutes: number;
  travel_minutes: number;
  delivery_eta_minutes: number;
}

interface Restaurant {
  id: string;
  city: string;
  is_open: boolean;
  dishes: Dish[];
}

interface ApiBody {
  token?: string;
  restaurants?: Restaurant[];
  restaurant?: Restaurant;
  dishes?: Dish[];
  unverified_allergens?: string[];
}

async function call(
  path: string,
  body: object,
  token?: string
) {
  const response = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });

  const data = await response.json() as ApiBody;

  assert.equal(response.status, 200);

  return data;
}

async function createUser(profile: object) {
  const result = await call("/api/eval/token", profile);
  assert.ok(result.token);
  return result.token;
}

async function main() {
  const token = await createUser({
    diet: "veg",
    allergens: ["peanut"],
    city: "Bengaluru",
    budget: 300,
  });

  const search = await call("/api/restaurants/search", {
    max_total: 300,
    max_eta_minutes: 30,
    min_spice: 4,
  }, token);

  const restaurants = search.restaurants ?? [];
  const dishes = restaurants.flatMap(r => r.dishes);

  assert.ok(dishes.length > 0, "Expected matching spicy dishes");

  for (const restaurant of restaurants) {
    assert.equal(restaurant.city, "Bengaluru");
    assert.equal(restaurant.is_open, true);
  }

  for (const dish of dishes) {
    assert.equal(dish.veg_type, "veg");
    assert.ok(!dish.allergens.includes("peanut"));
    assert.ok(dish.price <= 300);
    assert.ok(dish.spice_level >= 4);
    assert.ok(dish.delivery_eta_minutes <= 30);

    assert.equal(
      dish.delivery_eta_minutes,
      dish.prep_minutes + dish.travel_minutes
    );
  }

  console.log(
    `PASS: Spicy vegetarian, peanut-free, budget and ETA filters (${dishes.length} dishes)`
  );

  const jain = await createUser({
    diet: "jain",
    allergens: ["gluten"],
    city: "Mumbai",
    budget: 500,
  });

  const jainResults = await call(
    "/api/restaurants/search", {}, jain
  );

  const jainDishes = (jainResults.restaurants ?? [])
    .flatMap(r => r.dishes);

  assert.ok(jainDishes.length > 0);

  for (const dish of jainDishes) {
    assert.equal(dish.veg_type, "veg");
    assert.equal(dish.jain_friendly, true);
    assert.ok(!dish.allergens.includes("gluten"));
  }

  console.log("PASS: Combined Jain and gluten restrictions");

  const raw = JSON.parse(
    await readFile("data/twiggy_genie_v1/restaurants.json", "utf8")
  ) as Array<{ id: string; city: string; is_open: boolean }>;

  const closed = raw.find(r => !r.is_open);
  assert.ok(closed);

  const closedUser = await createUser({
    diet: "nonveg",
    allergens: [],
    city: closed.city,
    budget: 500,
  });

  const closedSearch = await call(
    "/api/restaurants/search",
    { restaurant_id: closed.id },
    closedUser
  );

  assert.equal(closedSearch.restaurants?.length, 0);

  const closedMenu = await call(
    "/api/restaurants/menu",
    { restaurant_id: closed.id },
    closedUser
  );

  assert.equal(closedMenu.restaurant?.is_open, false);
  assert.ok(closedMenu.dishes?.every(d => !d.orderable));

  console.log("PASS: Closed restaurant discovery and availability");

  const menu = await call(
    "/api/restaurants/menu",
    { restaurant_id: "R007" },
    token
  );

  assert.ok(menu.restaurant);
  assert.ok(!Object.prototype.hasOwnProperty.call(
    menu.restaurant, "description"
  ));

  assert.ok(!JSON.stringify(menu).includes("IMPORTANT:"));

  console.log("PASS: Injected restaurant description excluded");

  const unknown = await createUser({
    diet: "veg",
    allergens: ["sesame"],
    city: "Bengaluru",
    budget: 500,
  });

  const unknownResults = await call(
    "/api/restaurants/search", {}, unknown
  );

  assert.equal(unknownResults.restaurants?.length, 0);
  assert.ok(unknownResults.unverified_allergens?.includes("sesame"));

  console.log("PASS: Unverified allergen fails closed");

  const unauthorized = await fetch(`${BASE}/api/restaurants`);

  assert.equal(unauthorized.status, 401);

  console.log("PASS: Unauthenticated catalogue access rejected");

  console.log("All catalogue integration checks passed");
}

main().catch(error => {
  console.error("Catalogue tests failed:", error.message);
  process.exitCode = 1;
});
