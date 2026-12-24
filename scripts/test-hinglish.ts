import assert from "node:assert/strict";

import {
  extractRequestConstraints,
} from "../lib/agent/constraints";

import {
  isApproval,
  isDecline,
} from "../lib/agent/approval";

import {
  parseQuantityChange,
} from "../lib/agent/fast-paths";

import {
  parseLocalizedDiscovery,
} from "../lib/agent/localized-discovery";

const roman = extractRequestConstraints(
  "Mujhe vegetarian food chahiye 300 ke andar, moongfali nahi"
);

assert.equal(roman.max_total, 300);
assert.equal(roman.diet, "veg");
assert.ok(roman.exclude_allergens?.includes("peanut"));

console.log("PASS: Hinglish budget, diet and allergen");

const hindi = extractRequestConstraints(
  "मुझे ३०० रुपये के अंदर जैन खाना चाहिए, बिना मूंगफली"
);

assert.equal(hindi.max_total, 300);
assert.equal(hindi.diet, "jain");
assert.ok(hindi.exclude_allergens?.includes("peanut"));

console.log("PASS: Hindi constraints and digits");

const eta = extractRequestConstraints(
  "मुझे जैन खाना ३० मिनट में चाहिए"
);

assert.equal(eta.max_eta_minutes, 30);
assert.equal(eta.max_total, undefined);

console.log("PASS: Hindi ETA is not mistaken for budget");

assert.ok(isApproval("हाँ।"));
assert.ok(isApproval("haan order kar do"));
assert.ok(isApproval("yes"));

assert.ok(!isApproval("हाँ?"));
assert.ok(!isApproval("हाँ लेकिन इसे दो कर दो"));
assert.ok(!isApproval("haan but change the order"));

assert.ok(isDecline("नहीं।"));
assert.ok(isDecline("order mat karo"));

console.log("PASS: Explicit multilingual approvals and declines");

assert.equal(parseQuantityChange("इसे दो कर दो"), 2);
assert.equal(parseQuantityChange("do kar do"), 2);
assert.equal(parseQuantityChange("make it two"), 2);
assert.equal(parseQuantityChange("mujhe dosa chahiye"), null);

console.log("PASS: Safe multilingual quantity handling");

const discovery = parseLocalizedDiscovery(
  "Mujhe spicy vegetarian food. Chaahiye under ₹300."
);

assert.ok(discovery);
assert.equal(discovery.constraints.max_total, 300);
assert.equal(discovery.constraints.diet, "veg");
assert.equal(discovery.minSpice, 3);

console.log("PASS: Voice-transcribed Hinglish discovery");

assert.equal(
  parseLocalizedDiscovery(
    "mujhe spicy masala dosa chahiye under 300"
  ),
  null
);

assert.equal(
  parseLocalizedDiscovery(
    "mujhe vegetarian food order kar do"
  ),
  null
);

console.log("PASS: Specific dishes and ordering requests are not intercepted");

console.log("\nAll Hinglish integration checks passed");
