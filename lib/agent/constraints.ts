import { normalizeHinglishText } from "./hinglish";
import type { OrderConstraints } from "@/lib/schemas/commerce";

const allergenPatterns: Record<string, string> = {
  peanut: "peanuts?|groundnuts?",
  tree_nut:
    "tree[ -]?nuts?|almonds?|cashews?|walnuts?|pistachios?",
  dairy: "dairy|milk|lactose",
  gluten: "gluten|wheat",
  soy: "soy|soya|soybeans?",
  egg: "eggs?",
  shellfish: "shellfish|prawns?|shrimp|crab|lobster",
};

export function extractRequestConstraints(
  message: string
): OrderConstraints {
  const text = normalizeHinglishText(message);

  const constraints: OrderConstraints = {};

  const budgetPattern =
    /(?:under|below|less than|within|up to|at most|budget(?:\s+of|\s+is)?|maximum|max)\s*[:=]?\s*(?:₹|rs\.?|inr)?\s*(\d[\d,]*)/gi;

  const budgets: number[] = [];

  for (const match of text.matchAll(budgetPattern)) {
    const remaining = text.slice(
      (match.index ?? 0) + match[0].length
    );

    if (
      /^\s*(?:minutes?|mins?|hours?|seconds?)\b/.test(
        remaining
      )
    ) {
      continue;
    }

    const amount = Number(match[1].replace(/,/g, ""));

    if (Number.isSafeInteger(amount) && amount > 0) {
      budgets.push(amount);
    }
  }

  if (budgets.length > 0) {
    constraints.max_total = Math.min(...budgets);
  }

  const etaMatch = text.match(
    /\b(\d{1,3})\s*(?:minutes?|mins?)\b/
  );

  if (etaMatch && Number(etaMatch[1]) > 0) {
    constraints.max_eta_minutes = Number(etaMatch[1]);
  }

  if (/\bjain\b/.test(text)) {
    constraints.diet = "jain";
  } else if (
    /\b(?:vegetarian|veg)\b/.test(text) &&
    !/\bnon[\s-]?(?:veg|vegetarian)\b/.test(text)
  ) {
    constraints.diet = "veg";
  } else if (/\beggetarian\b/.test(text)) {
    constraints.diet = "eggetarian";
  }

  const excluded = new Set<string>();

  for (const [allergen, pattern] of Object.entries(
    allergenPatterns
  )) {
    const before = new RegExp(
      `\\b(?:no|without|avoid|exclude|allergic to|allergy to|free of)\\s+(?:${pattern})\\b`,
      "i"
    );

    const after = new RegExp(
      `\\b(?:${pattern})[\\s-]*(?:free|allergy|allergic|intolerance)\\b`,
      "i"
    );

    if (before.test(text) || after.test(text)) {
      excluded.add(allergen);
    }
  }

  if (/\b(?:no nuts|nut allergy|nut-free)\b/.test(text)) {
    excluded.add("peanut");
    excluded.add("tree_nut");
  }

  if (excluded.size > 0) {
    constraints.exclude_allergens = [...excluded];
  }

  return constraints;
}

function minimum(
  first?: number,
  second?: number
): number | undefined {
  const values = [first, second].filter(
    (value): value is number =>
      typeof value === "number"
  );

  return values.length > 0
    ? Math.min(...values)
    : undefined;
}

const dietRank = {
  nonveg: 0,
  eggetarian: 1,
  veg: 2,
  jain: 3,
};

export function strengthenConstraints<
  T extends OrderConstraints
>(
  args: T,
  required: OrderConstraints
): T {
  const diet =
    required.diet &&
    (
      !args.diet ||
      dietRank[required.diet] > dietRank[args.diet]
    )
      ? required.diet
      : args.diet;

  return {
    ...args,

    max_total: minimum(
      args.max_total,
      required.max_total
    ),

    max_eta_minutes: minimum(
      args.max_eta_minutes,
      required.max_eta_minutes
    ),

    diet,

    exclude_allergens: [
      ...new Set([
        ...(args.exclude_allergens || []),
        ...(required.exclude_allergens || []),
      ]),
    ],
  };
}

export function isDelegatedOrder(
  message: string,
  constraints: OrderConstraints
): boolean {
  const text = normalizeHinglishText(message);

  if (
    /\b(?:do not|don't|dont|never|just recommend|only suggest)\b/.test(text)
  ) {
    return false;
  }

  const broadMealRequest =
    /^(?:please\s+)?(?:order(?:\s+me)?|get\s+me|give\s+me|pick(?:\s+me)?|choose(?:\s+me)?)\s+(?:(?:a|an|some)\s+)?(?:(?:light|healthy|quick|simple|filling|jain|vegetarian|veg|eggetarian|non[- ]?veg|spicy|mild|affordable)\s+)*(?:meal|lunch|dinner|breakfast|snack|food)(?:\s+please)?[.!]?$/i.test(
      text.trim()
    );

  const delegatesChoice =
    broadMealRequest ||
    /\border(?:\s+me)?\s+(?:something|anything)\b/.test(
      text
    );

  const meaningfulConstraints =
    Object.keys(constraints).length > 0 ||
    /\b(?:spicy|mild)\b/.test(text);

  return delegatesChoice && meaningfulConstraints;
}


