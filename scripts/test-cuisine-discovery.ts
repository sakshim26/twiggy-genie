import { strict as assert } from "node:assert";

import {
  parseEnglishDiscovery,
  processEnglishDiscovery,
} from "../lib/agent/english-discovery";

import type { McpExecutor } from "../lib/agent/mcp-executor";

async function main() {
  const chinese = parseEnglishDiscovery(
    "Chinese food, I am allergic to soy"
  );

  assert.ok(chinese);
  assert.equal(chinese.filters.cuisine, "chinese");
  assert.ok(chinese.filters.exclude_allergens?.includes("soy"));

  console.log("PASS: Cuisine and soy exclusion preserved");

  const southIndian = parseEnglishDiscovery(
    "Recommend South Indian food without dairy"
  );

  assert.ok(southIndian);
  assert.equal(southIndian.filters.cuisine, "south indian");
  assert.ok(
    southIndian.filters.exclude_allergens?.includes("dairy")
  );

  console.log("PASS: Generalized cuisine allergy discovery");

  assert.equal(
    parseEnglishDiscovery("Order Chinese noodles without soy"),
    null
  );

  assert.equal(
    parseEnglishDiscovery("Chinese food without soy in Mumbai"),
    null
  );

  console.log("PASS: Ordering and location requests not intercepted");

  let calls = 0;

  const executor = {
    async call(name: string, args: Record<string, unknown>) {
      calls += 1;

      assert.equal(name, "search_restaurants");
      assert.equal(args.city, "Bengaluru");
      assert.equal(args.cuisine, "chinese");

      assert.deepEqual(args.exclude_allergens, ["soy"]);

      return {
        ok: true,
        data: {
          restaurants: [],
          total_restaurants: 0,
          total_matching_dishes: 0,
          unverified_allergens: [],
        },
      };
    },
  } as unknown as McpExecutor;

  const response = await processEnglishDiscovery(
    chinese,
    {
      city: "Bengaluru",
      diet: "veg",
      allergens: ["soy"],
    },
    executor
  );

  assert.equal(calls, 1);
  assert.match(response, /allergy restrictions/i);
  assert.match(response, /soy/i);
  assert.match(response, /without changing them/i);

  console.log("PASS: No-match response preserves allergy restrictions");

  console.log("All cuisine safety checks passed");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
