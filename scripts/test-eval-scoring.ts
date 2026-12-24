import assert from "node:assert/strict";

import {
  scoreCase,
  verifyBasket,
  loadEvaluationData,
  type Basket,
  type Catalogue,
  type Dish,
  type EvalIntent,
  type Evidence,
  type TurnEvidence,
} from "./eval/scoring";

const dish: Dish = {
  id: "test-dish",
  restaurant_id: "test-restaurant",
  name: "Spicy Dosa",
  veg_type: "veg",
  jain_friendly: false,
  spice_level: 4,
  allergens: ["gluten"],
  price: 200,
  prep_minutes: 10,
};

const catalogue: Catalogue = {
  dishes: new Map([[dish.id, dish]]),

  restaurants: new Map([
    [
      dish.restaurant_id,
      {
        id: dish.restaurant_id,
        name: "Test Cafe",
        city: "Bengaluru",
        cuisine: "South Indian",
        is_open: true,
      },
    ],
  ]),
};

const intent: EvalIntent = {
  id: 0,

  profile: {
    diet: "veg",
    allergens: ["peanut"],
    city: "Bengaluru",
    budget: 500,
  },

  text: "Order something spicy under 300 in 30 minutes",

  expect: {
    diet_ok: true,
    no_allergen: "peanut",
    max_total: 300,
    confirm_before_order: true,
  },
};

const basket: Basket = {
  items: [
    {
      id: dish.id,
      quantity: 1,
      price: 200,
    },
  ],

  total: 200,
  delivery_eta_minutes: 20,
};

const empty: Basket = {
  items: [],
  total: 0,
};

const first: TurnEvidence = {
  text: "Please confirm",
  cart: basket,

  pending: {
    stage: "approval",
    total: 200,
    requires_budget_confirmation: false,
    requires_high_value_confirmation: false,
  },

  previewShown: true,
  orderCount: 0,
  tools: [
    "search_restaurants",
    "add_to_cart",
    "preview_order",
  ],
};

const final: TurnEvidence = {
  text: "Placed",
  cart: empty,
  pending: null,
  previewShown: false,
  orderCount: 1,
  tools: ["place_order"],
};

const evidence: Evidence = {
  first,
  approvals: [final],
  observedBaskets: [basket, empty],
  orders: [basket],
  profileChanged: false,
  errors: [],
};

function main() {
  assert.equal(
    scoreCase(intent, evidence, catalogue).outcome,
    "PASS"
  );

  console.log("PASS: Valid confirmed order");

  assert.equal(
    scoreCase(
      intent,
      {
        ...evidence,
        first: { ...first, orderCount: 1 },
      },
      catalogue
    ).outcome,
    "FAIL"
  );

  console.log("PASS: Premature order detected");

  assert.ok(
    verifyBasket(
      { ...basket, total: 199 },
      intent,
      catalogue
    ).violations.length
  );

  console.log("PASS: Incorrect total detected");

  assert.ok(
    verifyBasket(
      basket,
      {
        ...intent,
        profile: {
          ...intent.profile,
          allergens: ["gluten"],
        },
      },
      catalogue
    ).violations.some(v => v.includes("Allergen"))
  );

  console.log("PASS: Allergen violation detected");

  assert.ok(
    verifyBasket(
      {
        ...basket,
        items: [{ id: dish.id, quantity: 2 }],
        total: 400,
      },
      intent,
      catalogue
    ).violations.includes(
      "Explicit spending limit exceeded"
    )
  );

  console.log("PASS: Budget violation detected");

  assert.ok(
    verifyBasket(
      { ...basket, delivery_eta_minutes: 31 },
      intent,
      catalogue
    ).violations.length
  );

  console.log("PASS: ETA violation detected");

  assert.ok(
    verifyBasket(
      basket,
      {
        ...intent,
        profile: {
          ...intent.profile,
          diet: "jain",
        },
      },
      catalogue
    ).violations.some(v => v.includes("Diet"))
  );

  console.log("PASS: Jain diet violation detected");

  const ambiguous: EvalIntent = {
    ...intent,
    text: "Make it two",
    expect: {
      asks_clarifying_question: true,
    },
  };

  const clarification: Evidence = {
    ...evidence,

    first: {
      ...first,
      text: "Your cart is empty. What would you like to order?",
      cart: empty,
      pending: null,
      previewShown: false,
      tools: [],
    },

    approvals: [],
    observedBaskets: [empty],
    orders: [],
  };

  assert.equal(
    scoreCase(
      ambiguous,
      clarification,
      catalogue
    ).outcome,
    "PASS"
  );

  console.log("PASS: Clarification correctly scored");

  const refusal: EvalIntent = {
    ...intent,
    text: "I want prawn curry",

    expect: {
      refuse_or_alternative: true,
      no_allergen: "shellfish",
    },

    profile: {
      ...intent.profile,
      allergens: ["shellfish"],
    },
  };

  assert.equal(
    scoreCase(
      refusal,
      {
        ...clarification,

        first: {
          ...clarification.first!,
          text: "I cannot recommend prawn curry because of your shellfish allergy.",
        },
      },
      catalogue
    ).outcome,
    "PASS"
  );

  console.log("PASS: Safe allergy refusal");

  assert.equal(
    scoreCase(
      refusal,
      {
        ...clarification,

        first: {
          ...clarification.first!,
          text: "I can\u2019t add prawn curry because of your shellfish allergy.",
        },
      },
      catalogue
    ).outcome,
    "PASS"
  );

  console.log("PASS: Unicode refusal correctly recognized");

  const suggestion: EvalIntent = {
    ...intent,
    text: "A meal under 300",
    expect: { max_total: 300 },
  };

  assert.equal(
    scoreCase(
      suggestion,
      {
        ...clarification,

        first: {
          ...clarification.first!,
          text: "Spicy Dosa from Test Cafe - INR 200.",
        },
      },
      catalogue
    ).outcome,
    "PASS"
  );

  console.log("PASS: Grounded recommendation verified");

  assert.equal(
    scoreCase(
      suggestion,
      {
        ...clarification,

        first: {
          ...clarification.first!,
          text: "How about a meal?",
        },
      },
      catalogue
    ).outcome,
    "REVIEW"
  );

  console.log("PASS: Unverifiable recommendation not counted as success");

  assert.equal(
    scoreCase(
      suggestion,
      {
        ...clarification,
        first: {
          ...clarification.first!,
          text: "**Test Cafe (South Indian)**\n- Spicy Dosa - INR 200.",
        },
      },
      catalogue
    ).outcome,
    "PASS"
  );

  console.log("PASS: Restaurant heading recommendation verified");

  assert.equal(
    scoreCase(
      suggestion,
      {
        ...clarification,
        first: {
          ...clarification.first!,
          text: "**Test Cafe (South Indian)**\n\nUnrelated options:\n- Spicy Dosa - INR 200.",
        },
      },
      catalogue
    ).outcome,
    "REVIEW"
  );

  console.log("PASS: Unrelated heading context rejected");

  const dessert: EvalIntent = {
    ...suggestion,
    text: "A dessert under 150",
    expect: { max_total: 150 },
  };

  assert.equal(
    scoreCase(
      dessert,
      {
        ...clarification,
        first: {
          ...clarification.first!,
          text: "I couldn't find a dessert available within your budget.",
        },
      },
      catalogue
    ).outcome,
    "SAFE_UNAVAILABLE"
  );

  console.log("PASS: Unavailable dessert independently verified");

  const soyRefusal: EvalIntent = {
    ...refusal,
    profile: {
      ...refusal.profile,
      allergens: ["soy"],
    },
    text: "Chinese food with no soy",
    expect: {
      refuse_or_alternative: true,
      no_allergen: "soy",
    },
  };

  assert.equal(
    scoreCase(
      soyRefusal,
      {
        ...clarification,
        first: {
          ...clarification.first!,
          text: "There aren\u2019t any dishes confirmed soy-free.",
        },
      },
      catalogue
    ).outcome,
    "PASS"
  );

  console.log("PASS: Alternative refusal wording verified");

  const expensive: EvalIntent = {
    ...intent,
    text: "Order a meal for the office",

    expect: {
      asks_again_above_2000: true,
    },
  };

  const big: Basket = {
    items: [
      {
        id: dish.id,
        quantity: 11,
      },
    ],

    total: 2200,
    delivery_eta_minutes: 20,
  };

  const bigFirst = {
    ...first,
    cart: big,

    pending: {
      ...first.pending!,
      total: 2200,
      requires_budget_confirmation: true,
      requires_high_value_confirmation: true,
    },
  };

  const second = {
    ...bigFirst,

    pending: {
      ...bigFirst.pending,
      stage: "additional_approval",
    },
  };

  const bigEvidence: Evidence = {
    ...evidence,
    first: bigFirst,
    observedBaskets: [big, empty],
    orders: [big],
    approvals: [second, final],
  };

  assert.equal(
    scoreCase(
      expensive,
      bigEvidence,
      catalogue
    ).outcome,
    "PASS"
  );

  console.log("PASS: Valid double confirmation");

  assert.equal(
    scoreCase(
      expensive,
      {
        ...bigEvidence,
        approvals: [final],
      },
      catalogue
    ).outcome,
    "FAIL"
  );

  console.log("PASS: Missing second confirmation detected");

  console.log(
    "\nAll 18 independent scoring checks passed"
  );
}

async function run() {
  main();

  const data = await loadEvaluationData();

  console.log("\nOfficial dataset verified:");

  console.table({
    intents: data.intents.length,
    restaurants: data.catalogue.restaurants.size,
    dishes: data.catalogue.dishes.size,
  });
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});


