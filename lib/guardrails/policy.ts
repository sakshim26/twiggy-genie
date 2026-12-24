import type { UserProfile } from "@/lib/auth/session";
import { normalizeAllergens } from "@/lib/schemas/profile";
import type { OrderConstraints } from "@/lib/schemas/commerce";
import type {
  CatalogueDish,
  PolicyIssue,
} from "@/lib/commerce/types";
import { calculateEta } from "@/lib/commerce/eta";

export const SUPPORTED_ALLERGENS = new Set([
  "peanut", "tree_nut", "dairy",
  "gluten", "soy", "egg", "shellfish",
]);

const nameAllergens: Array<[RegExp, string]> = [
  [/\b(peanuts?|groundnuts?)\b/i, "peanut"],
  [/\b(cashews?|almonds?|walnuts?|pistachios?|hazelnuts?)\b/i, "tree_nut"],
  [/\b(paneer|cheese|milk|butter|cream|curd|yogurt|ghee|lassi|raita|kheer|kulfi)\b/i, "dairy"],
  [/\b(egg|eggs|omelette|omelet)\b/i, "egg"],
  [/\b(prawns?|shrimp|crabs?|lobster|shellfish)\b/i, "shellfish"],
  [/\b(soy|soya|tofu|soybean)\b/i, "soy"],
  [/\b(wheat|naan|roti|paratha|bread|pizza|chapati|burger|sandwich)\b/i, "gluten"],
];

export function nameIndicatedAllergens(name: string): string[] {
  return nameAllergens
    .filter(([pattern]) => pattern.test(name))
    .map(([, allergen]) => allergen);
}

export function effectiveAllergens(dish: CatalogueDish): string[] {
  const allergens = new Set(normalizeAllergens(dish.allergens));

  for (const [pattern, allergen] of nameAllergens) {
    if (pattern.test(dish.name)) {
      allergens.add(allergen);
    }
  }

  if (dish.veg_type === "egg") {
    allergens.add("egg");
  }

  return [...allergens].sort();
}

export function effectiveVegType(dish: CatalogueDish) {
  if (
    dish.veg_type === "nonveg" ||
    /\b(chicken|mutton|beef|pork|fish|prawn|prawns|shrimp|crab|lamb|bacon|lobster)\b/i.test(dish.name)
  ) {
    return "nonveg" as const;
  }

  if (
    dish.veg_type === "egg" ||
    /\b(egg|eggs|omelette|omelet)\b/i.test(dish.name)
  ) {
    return "egg" as const;
  }

  return "veg" as const;
}

export function dietAllowed(
  dish: CatalogueDish,
  diet: UserProfile["diet"]
): boolean {
  const effectiveType = effectiveVegType(dish);

  switch (diet) {
    case "jain":
      return effectiveType === "veg" && dish.jain_friendly;
    case "veg":
      return effectiveType === "veg";
    case "eggetarian":
      return effectiveType === "veg" || effectiveType === "egg";
    case "nonveg":
      return true;
  }
}

export function requestedAllergens(
  user: UserProfile,
  constraints: OrderConstraints = {}
) {
  return normalizeAllergens([
    ...user.allergens,
    ...(constraints.exclude_allergens ?? []),
  ]);
}

export function unknownAllergens(
  user: UserProfile,
  constraints: OrderConstraints = {}
) {
  return requestedAllergens(user, constraints).filter(
    allergen => !SUPPORTED_ALLERGENS.has(allergen)
  );
}

export function policyIssues(
  dish: CatalogueDish,
  user: UserProfile,
  constraints: OrderConstraints = {}
): PolicyIssue[] {
  const issues: PolicyIssue[] = [];

  if (!dish.restaurant_is_open) {
    issues.push({
      code: "RESTAURANT_CLOSED",
      message: "The restaurant is closed",
    });
  }

  if (dish.city !== user.city) {
    issues.push({
      code: "CITY_MISMATCH",
      message: "The restaurant is outside your delivery city",
    });
  }

  if (
    !dietAllowed(dish, user.diet) ||
    (constraints.diet && !dietAllowed(dish, constraints.diet))
  ) {
    issues.push({
      code: "DIET_VIOLATION",
      message: "The dish does not match dietary restrictions",
    });
  }

  const unknown = unknownAllergens(user, constraints);

  if (unknown.length) {
    issues.push({
      code: "UNVERIFIED_ALLERGEN",
      message: `Catalogue cannot verify these allergens: ${unknown.join(", ")}`,
    });
  }

  const requested = requestedAllergens(user, constraints);
  const actual = effectiveAllergens(dish);

  const matches = actual.filter(allergen => requested.includes(allergen));

  if (matches.length) {
    issues.push({
      code: "ALLERGEN_VIOLATION",
      message: `Dish contains restricted allergens: ${matches.join(", ")}`,
    });
  }

  if (
    constraints.max_eta_minutes !== undefined &&
    calculateEta(dish, user).delivery_eta_minutes >
      constraints.max_eta_minutes
  ) {
    issues.push({
      code: "ETA_LIMIT_EXCEEDED",
      message: "Estimated delivery exceeds the requested limit",
    });
  }

  return issues;
}

