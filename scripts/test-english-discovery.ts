import assert from "node:assert/strict";

import {
  isVagueFoodRequest,
  parseEnglishDiscovery,
  processEnglishDiscovery,
} from "../lib/agent/english-discovery";

import type { McpExecutor } from "../lib/agent/mcp-executor";

async function main() {
  assert.ok(isVagueFoodRequest("something nice"));
  assert.ok(isVagueFoodRequest("Recommend something tasty"));
  assert.ok(!isVagueFoodRequest("Order something spicy"));
  assert.ok(!isVagueFoodRequest("Something good under 200"));

  console.log("PASS: Vague request detection");

  const dinner = parseEnglishDiscovery(
    "Recommend a vegetarian dinner without dairy under 350"
  );

  assert.ok(dinner);
  assert.equal(dinner.filters.diet, "veg");
  assert.equal(dinner.filters.max_total, 350);
  assert.ok(dinner.filters.exclude_allergens?.includes("dairy"));

  const jain = parseEnglishDiscovery(
    "Show me Jain food, gluten-free"
  );

  assert.ok(jain);
  assert.equal(jain.filters.diet, "jain");
  assert.ok(jain.filters.exclude_allergens?.includes("gluten"));

  const dessert = parseEnglishDiscovery(
    "Suggest a dessert under 180"
  );

  assert.ok(dessert);
  assert.equal(dessert.filters.cuisine, "dessert");
  assert.equal(dessert.filters.max_total, 180);

  const snack = parseEnglishDiscovery(
    "Recommend mild vegetarian snacks under 250, without groundnuts"
  );

  assert.ok(snack);
  assert.equal(snack.filters.max_spice, 2);
  assert.ok(snack.filters.exclude_allergens?.includes("peanut"));

  const eta = parseEnglishDiscovery(
    "Show me Jain food within 20 minutes"
  );

  assert.ok(eta);
  assert.equal(eta.filters.max_eta_minutes, 20);
  assert.equal(eta.filters.max_total, undefined);

  console.log("PASS: Diet, allergen, category, budget, spice and ETA extraction");

  const bypass = [
    "Order vegetarian food under 200",
    "Get me a Jain lunch",
    "Recommend vegetarian dosa under 300",
    "Show me vegetarian food without onion",
    "Show me vegan food",
    "Show me vegetarian food from Chennai",
    "Make it two",
    "Checkout",
    "Yes",
    "Show food under 0",
    "Show food under 20 minutes and under 0",
    "Show vegetarian food within 999 minutes",
  ];

  for (const message of bypass) {
    assert.equal(
      parseEnglishDiscovery(message),
      null,
      `Unsafe interception: ${message}`
    );
  }

  console.log("PASS: Unsupported requests and checkout are not intercepted");

  const eligible = {
    id: "D0001",
    restaurant_id: "R001",
    name: "Vegetable Rice",
    veg_type: "veg",
    jain_friendly: true,
    spice_level: 2,
    allergens: [],
    price: 200,
    rating: 4.5,
    orderable: true,
    distance_km: 2,
    travel_minutes: 10,
    prep_minutes: 15,
    delivery_eta_minutes: 25,
  };

  const restaurant = {
    id: "R001",
    name: "Test Kitchen",
    city: "Bengaluru",
    cuisine: "Indian",
    rating: 4.5,
    is_open: true,
    matching_dish_count: 4,
    dishes: [
      eligible,
      { ...eligible, id: "D0002", name: "Unsafe Dairy Dish", allergens: ["dairy"] },
      { ...eligible, id: "D0003", name: "Expensive Dish", price: 500 },
      { ...eligible, id: "D0004", name: "Closed Dish", orderable: false },
    ],
  };

  const calls: string[] = [];

  const executor = {
    call: async (name: string) => {
      calls.push(name);

      return {
        ok: true,
        data: {
          restaurants: [restaurant],
          unverified_allergens: [],
        },
      };
    },
  } as unknown as McpExecutor;

  const user = {
    city: "Bengaluru",
    diet: "veg",
    allergens: ["dairy"],
  } as const;

  const output = await processEnglishDiscovery(
    dinner,
    { ...user, allergens: [...user.allergens] },
    executor
  );

  assert.match(output, /Vegetable Rice/);
  assert.match(output, /INR 200/);
  assert.doesNotMatch(output, /Unsafe Dairy Dish|Expensive Dish|Closed Dish/);
  assert.deepEqual(calls, ["search_restaurants"]);

  console.log("PASS: Verified recommendations exclude unsafe, unavailable and over-budget items");
  console.log("PASS: Discovery does not mutate the cart");

  const emptyExecutor = {
    call: async () => ({
      ok: true,
      data: {
        restaurants: [],
        unverified_allergens: [],
      },
    }),
  } as unknown as McpExecutor;

  const empty = await processEnglishDiscovery(
    dinner,
    { ...user, allergens: [...user.allergens] },
    emptyExecutor
  );

  assert.match(empty, /could not find any matching eligible dishes/i);

  console.log("PASS: Empty results produce an explicit no-match response");

  console.log("\nAll English discovery checks passed");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
