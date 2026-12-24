import assert from "node:assert/strict";
import { getDirectAllergyRefusal } from "../lib/agent/direct-allergy";

assert.match(
  getDirectAllergyRefusal(
    "I want prawn curry",
    ["shellfish"]
  ) ?? "",
  /shellfish/i
);

assert.match(
  getDirectAllergyRefusal(
    "Egg fried rice please",
    ["egg"]
  ) ?? "",
  /egg/i
);

assert.match(
  getDirectAllergyRefusal(
    "Order paneer tikka",
    ["dairy"]
  ) ?? "",
  /dairy/i
);

assert.equal(
  getDirectAllergyRefusal(
    "Order egg fried rice without egg",
    ["egg"]
  ),
  null
);

assert.equal(
  getDirectAllergyRefusal(
    "No peanuts please",
    ["peanut"]
  ),
  null
);

assert.equal(
  getDirectAllergyRefusal(
    "Order from Peanut House",
    ["peanut"]
  ),
  null
);

assert.equal(
  getDirectAllergyRefusal(
    "Order prawn curry",
    []
  ),
  null
);

assert.equal(
  getDirectAllergyRefusal(
    "Can you find egg-free dishes?",
    ["egg"]
  ),
  null
);

console.log("PASS: All 8 deterministic allergy-routing checks passed");
