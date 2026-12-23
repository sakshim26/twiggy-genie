import assert from "node:assert/strict";

import { connectTwiggyMcp } from "../lib/mcp/client";
import { cartOutputSchema } from "../lib/mcp/schemas";
import type { GenieEvent } from "../lib/agent/events";

const BASE =
  process.env.APP_BASE_URL ||
  "http://localhost:3000";

async function main() {
  const response = await fetch(
    `${BASE}/api/eval/token`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        diet: "veg",
        allergens: [],
        city: "Bengaluru",
        budget: 1500,
      }),
    }
  );

  assert.equal(response.status, 200);

  const { token } = await response.json();

  const client = await connectTwiggyMcp(
    BASE,
    token
  );

  async function chat(message: string) {
    const response = await fetch(
      `${BASE}/api/chat`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ message }),
      }
    );

    assert.equal(response.status, 200);

    const events: GenieEvent[] = (
      await response.text()
    )
      .split("\n")
      .filter(
        (line) => line.startsWith("data: ")
      )
      .map(
        (line) => JSON.parse(line.slice(6))
      );

    assert.ok(
      !events.some(
        (event) => event.type === "error"
      )
    );

    const metrics = events.find(
      (event) => event.type === "metrics"
    );

    assert.ok(metrics);
    assert.equal(metrics.provider, "none");
    assert.equal(metrics.input_tokens, 0);
    assert.equal(metrics.output_tokens, 0);

    console.log(
      `${message}: ${metrics.latency_ms} ms, zero LLM tokens`
    );

    return events;
  }

  try {
    const empty = await chat("Make it two");

    assert.ok(
      !empty.some(
        (event) => event.type === "preview"
      )
    );

    console.log(
      "PASS: Empty-cart quantity request asks for clarification"
    );

    const seed = await client.callTool({
      name: "add_to_cart",
      arguments: {
        operation: "add",
        dish_id: "D0001",
        quantity: 1,
      },
    });

    assert.ok(!seed.isError);

    const edited = await chat("Make it two");

    assert.ok(
      edited.some(
        (event) => event.type === "preview"
      )
    );

    const result = await client.callTool({
      name: "view_cart",
      arguments: {},
    });

    const cart = cartOutputSchema.parse(
      result.structuredContent
    );

    assert.equal(cart.items[0].quantity, 2);

    console.log(
      "PASS: Deterministic quantity update"
    );

    const preview = await chat("Checkout");

    assert.ok(
      preview.some(
        (event) => event.type === "preview"
      )
    );

    console.log(
      "PASS: Deterministic checkout preview"
    );

    const placed = await chat("yes");

    assert.ok(
      placed.some(
        (event) =>
          event.type === "order" &&
          event.status === "PLACED"
      )
    );

    console.log(
      "PASS: Explicit approval preserved"
    );

    console.log(
      "\nAll fast-path integration checks passed"
    );
  } finally {
    await client.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
