import assert from "node:assert/strict";
import { getDiningContext } from "../lib/context/dining";

async function main() {
  const originalFetch = globalThis.fetch;
  let calls = 0;

  try {
    globalThis.fetch = (async () => {
      calls++;
      throw new Error("Simulated weather service outage");
    }) as typeof fetch;

    const time = new Date("2026-12-24T02:30:00Z");

    const first = await getDiningContext("Chennai", time);
    const second = await getDiningContext("Chennai", time);

    assert.equal(first.weather, null);
    assert.equal(first.period, "breakfast");
    assert.equal(first.theme.label, "Start your morning");
    assert.equal(second.weather, null);
    assert.equal(calls, 1);

    console.log("PASS: Weather outage fallback");
    console.log("PASS: Failed weather requests are temporarily cached");

    globalThis.fetch = (async () => {
      calls++;

      return new Response(JSON.stringify({
        current: {
          temperature_2m: 34,
          weather_code: 0,
          precipitation: 0,
          time: "2026-12-24T14:00",
        },
      }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }) as typeof fetch;

    const available = await getDiningContext("Mumbai", time);
    await getDiningContext("Mumbai", time);

    assert.equal(available.weather?.temperature_c, 34);
    assert.equal(available.theme.label, "Something refreshing");
    assert.equal(calls, 2);

    console.log("PASS: Weather-responsive theme selection");
    console.log("PASS: Successful weather requests are cached");
    console.log("All weather service integration checks passed");
  } finally {
    globalThis.fetch = originalFetch;
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
