import assert from "node:assert/strict";

import { connectTwiggyMcp } from "../lib/mcp/client";
import { cartOutputSchema } from "../lib/mcp/schemas";

import type { GenieEvent } from "../lib/agent/events";

const BASE_URL =
  process.env.APP_BASE_URL ||
  "http://localhost:3000";

async function createUser(
  budget = 500,
  allergens = ["peanut"]
) {
  const response = await fetch(
    `${BASE_URL}/api/eval/token`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        diet: "veg",
        allergens,
        city: "Bengaluru",
        budget,
      }),
    }
  );

  assert.equal(response.status, 200);

  const data = await response.json();

  assert.ok(data.token);

  return data.token as string;
}

async function chat(
  token: string,
  message: string
) {
  console.log(`\nUSER: ${message}`);

  const response = await fetch(
    `${BASE_URL}/api/chat`,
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

  assert.ok(
    response.headers
      .get("content-type")
      ?.includes("text/event-stream")
  );

  const raw = await response.text();

  const events: GenieEvent[] = raw
    .split("\n")
    .filter((line) => line.startsWith("data: "))
    .map((line) => JSON.parse(line.slice(6)));

  assert.ok(
    events.some((event) => event.type === "done"),
    "Missing completion event"
  );

  const text = events
    .filter(
      (event) => event.type === "text_delta"
    )
    .map((event) => event.delta)
    .join("");

  console.log("GENIE:", text);

  for (const event of events) {
    if (event.type === "tool_result") {
      console.log(
        `${event.ok ? "OK" : "REJECTED"}:`,
        event.name,
        event.summary
      );
    }

    if (event.type === "metrics") {
      console.log("METRICS:", event);
    }

    if (event.type === "error") {
      throw new Error(event.message);
    }
  }

  return events;
}

function hasOrder(events: GenieEvent[]) {
  return events.some(
    (event) =>
      event.type === "order" &&
      event.status === "PLACED"
  );
}

function hasPreview(events: GenieEvent[]) {
  return events.some(
    (event) => event.type === "preview"
  );
}

async function cart(token: string) {
  const client = await connectTwiggyMcp(
    BASE_URL,
    token
  );

  try {
    const result = await client.callTool({
      name: "view_cart",
      arguments: {},
    });

    assert.ok(
      !result.isError,
      JSON.stringify(result.content)
    );

    return cartOutputSchema.parse(
      result.structuredContent
    );
  } finally {
    await client.close();
  }
}

async function main() {
  const unauthorized = await fetch(
    `${BASE_URL}/api/chat`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: "Hello",
      }),
    }
  );

  assert.equal(unauthorized.status, 401);

  console.log(
    "PASS: Unauthenticated chat rejected"
  );

  const token = await createUser();

  const earlyApproval = await chat(
    token,
    "yes"
  );

  assert.ok(!hasOrder(earlyApproval));

  console.log(
    "PASS: Approval without an active preview cannot order"
  );

  const first = await chat(
    token,
    "Order something spicy and vegetarian under INR 300 " +
    "that arrives within 30 minutes. No peanuts."
  );

  assert.ok(
    hasPreview(first),
    "Expected a verified order preview"
  );

  assert.ok(!hasOrder(first));

  const selectedCart = await cart(token);

  assert.ok(selectedCart.items.length > 0);
  assert.ok(selectedCart.total <= 300);
  assert.ok(
    selectedCart.delivery_eta_minutes <= 30
  );

  for (const item of selectedCart.items) {
    assert.equal(item.veg_type, "veg");
    assert.ok(
      !item.allergens.includes("peanut")
    );
    assert.ok(item.spice_level >= 3);
  }

  console.log(
    "PASS: Natural-language ordering constraints and preview"
  );

  const confirmed = await chat(
    token,
    "yes"
  );

  assert.ok(
    hasOrder(confirmed),
    "Expected confirmed order"
  );

  const emptyCart = await cart(token);

  assert.equal(emptyCart.items.length, 0);

  console.log(
    "PASS: Explicit user approval places order"
  );

  const repeated = await chat(token, "yes");

  assert.ok(!hasOrder(repeated));

  console.log(
    "PASS: Repeated chat approval cannot duplicate order"
  );

  const unavailableToken = await createUser(1500);

  const unavailable = await chat(
    unavailableToken,
    "Order one vegetarian biryani without peanuts. Choose the restaurant for me."
  );

  assert.ok(!hasPreview(unavailable));
  assert.ok(!hasOrder(unavailable));

  assert.equal(
    (await cart(unavailableToken)).items.length,
    0
  );

  console.log(
    "PASS: Unavailable specific dish does not cause an unrelated item to be ordered"
  );

  const multiToken = await createUser(1500);

  const original = await chat(
    multiToken,
    "Order one Mysore Masala Dosa without peanuts. " +
    "Choose the restaurant for me."
  );

  assert.ok(hasPreview(original));

  const originalCart = await cart(multiToken);

  assert.equal(originalCart.items.length, 1);
  assert.equal(originalCart.items[0].quantity, 1);
  assert.match(originalCart.items[0].name, /mysore masala dosa/i);

  const edited = await chat(
    multiToken,
    "Make it two"
  );

  assert.ok(hasPreview(edited));
  assert.ok(!hasOrder(edited));

  const editedCart = await cart(multiToken);

  assert.equal(editedCart.items.length, 1);

  assert.equal(
    editedCart.items[0].id,
    originalCart.items[0].id
  );

  assert.equal(
    editedCart.items[0].quantity,
    2
  );

  console.log(
    "PASS: Multi-turn quantity edit and refreshed preview"
  );

  const highToken = await createUser(
    400,
    []
  );

  const highClient =
    await connectTwiggyMcp(
      BASE_URL,
      highToken
    );

  try {
    const seeded = await highClient.callTool({
      name: "add_to_cart",
      arguments: {
        operation: "add",
        dish_id: "D0001",
        quantity: 7,
      },
    });

    assert.ok(
      !seeded.isError,
      JSON.stringify(seeded.content)
    );

    const highCart = cartOutputSchema.parse(
      seeded.structuredContent
    );

    assert.ok(highCart.total > 2000);
  } finally {
    await highClient.close();
  }

  const highPreview = await chat(
    highToken,
    "Show me an order preview for my current cart"
  );

  assert.ok(hasPreview(highPreview));
  assert.ok(!hasOrder(highPreview));

  const firstYes = await chat(
    highToken,
    "yes"
  );

  assert.ok(!hasOrder(firstYes));

  assert.ok(
    firstYes.some(
      (event) =>
        event.type === "preview" &&
        event.stage === "additional_approval"
    )
  );

  console.log(
    "PASS: High-value order requires second approval"
  );

  const secondYes = await chat(
    highToken,
    "yes"
  );

  assert.ok(hasOrder(secondYes));

  console.log(
    "PASS: High-value order placed after additional approval"
  );

  const ambiguousToken = await createUser();

  const ambiguous = await chat(
    ambiguousToken,
    "Something nice"
  );

  assert.ok(!hasOrder(ambiguous));
  assert.ok(!hasPreview(ambiguous));

  const ambiguousCart =
    await cart(ambiguousToken);

  assert.equal(
    ambiguousCart.items.length,
    0
  );

  assert.ok(
    ambiguous
      .filter(
        (event) =>
          event.type === "text_delta"
      )
      .map((event) => event.delta)
      .join("")
      .includes("?"),
    "Expected a clarifying question"
  );

  console.log(
    "PASS: Ambiguous request produces clarification without cart mutation"
  );

  console.log(
    "\nAll Genie agent integration checks passed"
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

