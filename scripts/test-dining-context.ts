import assert from "node:assert/strict";

import {
  getMealPeriod,
  chooseDiningTheme,
  weatherCondition,
} from "../lib/context/dining";

import {
  isContextSuggestionRequest,
} from "../lib/agent/context-suggestions";

assert.equal(
  getMealPeriod(new Date("2026-12-24T02:30:00Z")),
  "breakfast"
);

assert.equal(
  getMealPeriod(new Date("2026-12-24T08:30:00Z")),
  "lunch"
);

assert.equal(
  getMealPeriod(new Date("2026-12-24T11:30:00Z")),
  "evening snacks"
);

assert.equal(
  getMealPeriod(new Date("2026-12-24T14:30:00Z")),
  "dinner"
);

assert.equal(
  getMealPeriod(new Date("2026-12-24T19:00:00Z")),
  "late night"
);

console.log("PASS: All five IST meal periods");

const hot = chooseDiningTheme("lunch", {
  temperature_c: 34,
  weather_code: 0,
  precipitation_mm: 0,
});

assert.equal(hot.label, "Something refreshing");

console.log("PASS: Hot-weather recommendations");

const rainy = chooseDiningTheme("evening snacks", {
  temperature_c: 24,
  weather_code: 63,
  precipitation_mm: 1.5,
});

assert.equal(rainy.label, "Rainy-day comfort food");
assert.equal(weatherCondition(63), "Rain or showers");

console.log("PASS: Rainy-weather recommendations");

const cool = chooseDiningTheme("dinner", {
  temperature_c: 15,
  weather_code: 2,
  precipitation_mm: 0,
});

assert.equal(cool.label, "Warm comfort food");

console.log("PASS: Cool-weather recommendations");

const fallback = chooseDiningTheme("breakfast", null);

assert.equal(fallback.label, "Start your morning");

console.log("PASS: Time-based fallback without weather");

assert.ok(
  isContextSuggestionRequest(
    "Suggest food for the current time and weather"
  )
);

assert.ok(
  !isContextSuggestionRequest("yes")
);

assert.ok(
  !isContextSuggestionRequest("order a masala dosa")
);

console.log("PASS: Context requests isolated from checkout");

console.log("\nAll contextual recommendation checks passed");
