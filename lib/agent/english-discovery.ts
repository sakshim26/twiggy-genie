import { searchOutputSchema } from "@/lib/mcp/schemas";
import type { SearchFilters } from "@/lib/schemas/commerce";
import type { UserProfile } from "@/lib/auth/session";

import type { McpExecutor } from "./mcp-executor";
import { extractRequestConstraints } from "./constraints";

type DiscoveryRequest = {
  filters: SearchFilters;
  category: "dessert" | "food";
};

const allergens =
  "peanuts?|groundnuts?|tree[ -]?nuts?|almonds?|cashews?|walnuts?|pistachios?|dairy|milk|lactose|gluten|wheat|soy|soya|soybeans?|eggs?|shellfish|prawns?|shrimp|crab|lobster";

function normalize(message: string) {
  return message.normalize("NFKC").toLowerCase()
    .replace(/\s+/g, " ").trim();
}

export function isVagueFoodRequest(message: string) {
  return /^(?:(?:please )?(?:suggest|recommend|show me|find me) )?(?:something|anything)(?: (?:nice|good|tasty|delicious))?(?: please)?[.!?]*$/
    .test(normalize(message));
}

export function parseEnglishDiscovery(
  message: string
): DiscoveryRequest | null {
  const text = normalize(message);
  if (text.length > 240) return null;

  const dessert = /\bdesserts?\b/.test(text);
  const meal = /\b(?:meal|meals|lunch|dinner|breakfast|snack|snacks)\b/.test(text);

  if (!dessert && !meal && !/\bfood\b/.test(text)) return null;
  if (dessert && meal) return null;

  const constraints = extractRequestConstraints(text);

  // Recognize simple cuisine discovery with explicit
  // allergen restrictions, without intercepting named dishes.
  const cuisinePattern =
    /\b(?:chinese|north indian|south indian|italian|continental|asian|punjabi)\b/g;

  const cuisines = [...text.matchAll(cuisinePattern)];
  const cuisine = cuisines[0]?.[0];

  if (cuisines.length > 1 || (dessert && cuisine)) return null;

  if (cuisine && !constraints.exclude_allergens?.length) return null;
  const spicy = /\bspicy\b/.test(text);
  const mild = /\bmild\b/.test(text);

  if (spicy && mild) return null;

  if (!dessert && !spicy && !mild &&
      !Object.keys(constraints).length) {
    return null;
  }

  const etaMatches = [
    ...text.matchAll(/\b(\d{1,3})\s*(?:minutes?|mins?)\b/g)
  ];

  if (
    etaMatches.length > 1 ||
    (etaMatches.length > 0 && !constraints.max_eta_minutes)
  ) {
    return null;
  }

  const withoutEta = text.replace(
    /\b(?:(?:within|in|under|below|at most|up to)\s+)?\d{1,3}\s*(?:minutes?|mins?)\b/g,
    " "
  );

  const budgetPattern =
    /\b(?:under|below|less than|within|up to|at most|budget(?:\s+of|\s+is)?|maximum|max)\s*[:=]?\s*(?:₹|rs\.?|inr)?\s*(\d[\d,]*)(?:\s+rupees?)?/g;

  const budgets = [...withoutEta.matchAll(budgetPattern)]
    .map(match => Number(match[1].replace(/,/g, "")));

  if (
    budgets.some(value =>
      !Number.isSafeInteger(value) ||
      value <= 0 ||
      value > 100000
    ) ||
    (budgets.length > 0 &&
      constraints.max_total !== Math.min(...budgets)) ||
    (constraints.max_eta_minutes ?? 0) > 300
  ) {
    return null;
  }

  const remaining = withoutEta
    .replace(budgetPattern, " ")
    .replace(cuisinePattern, " ")
    .replace(new RegExp(
      "\\b(?:no|without|avoid|exclude|allergic to|allergy to|free of)\\s+(?:" +
      allergens + ")\\b", "g"
    ), " ")
    .replace(new RegExp(
      "\\b(?:" + allergens +
      ")[\\s-]*(?:free|allergy|allergic|intolerance)\\b", "g"
    ), " ")
    .replace(/\b(?:no nuts|nut allergy|nut-free)\b/g, " ")
    .replace(/\bi am\b/g, " ")
    .replace(/\b(?:can you|could you|would you|show me|suggest|recommend|find me|show|find)\b/g, " ")
    .replace(/\b(?:please|some|something|a|an|food|meal|meals|lunch|dinner|breakfast|snack|snacks|dessert|desserts|vegetarian|veg|jain|eggetarian|spicy|mild|and)\b/g, " ")
    .replace(/[\s.,!?]/g, "");

  // Unrecognized words may represent named dishes,
  // additional restrictions or another requested action.
  // Leave those requests to the ordinary agent.
  if (remaining.length > 0) return null;

  return {
    category: dessert ? "dessert" : "food",
    filters: {
      ...constraints,
      ...(dessert
        ? { cuisine: "dessert" }
        : cuisine
          ? { cuisine }
          : {}),
      min_spice: spicy ? 3 : undefined,
      max_spice: mild ? 2 : undefined,
      limit: 8,
      dishes_per_restaurant: 4,
    },
  };
}

function matchesDiet(
  diet: UserProfile["diet"] | undefined,
  dish: { veg_type: string; jain_friendly: boolean }
) {
  if (diet === "jain") {
    return dish.veg_type === "veg" && dish.jain_friendly;
  }

  if (diet === "veg") {
    return dish.veg_type === "veg";
  }

  if (diet === "eggetarian") {
    return dish.veg_type === "veg" || dish.veg_type === "egg";
  }

  return true;
}

export async function processEnglishDiscovery(
  request: DiscoveryRequest,
  user: Pick<UserProfile, "city" | "diet" | "allergens">,
  executor: McpExecutor
): Promise<string> {
  const filters = request.filters;

  const result = await executor.call(
    "search_restaurants",
    {
      ...filters,
      city: user.city,
    }
  );

  if (!result.ok) {
    return "I could not complete the catalogue search right now. Please try again.";
  }

  const data = searchOutputSchema.parse(result.data);

  if (
    Array.isArray(data.unverified_allergens) &&
    data.unverified_allergens.length > 0
  ) {
    return "I cannot verify all your allergen restrictions using this catalogue, so I cannot recommend a matching dish safely.";
  }

  const excluded = new Set([
    ...user.allergens,
    ...(filters.exclude_allergens ?? []),
  ]);

  const seen = new Set<string>();

  const options = data.restaurants
    .filter(restaurant =>
      restaurant.is_open &&
      restaurant.city === user.city &&
      (
        !filters.cuisine ||
        restaurant.cuisine.toLowerCase().includes(
          filters.cuisine.toLowerCase()
        )
      )
    )
    .flatMap(restaurant =>
      restaurant.dishes
        .filter(dish =>
          dish.orderable &&
          dish.restaurant_id === restaurant.id &&
          matchesDiet(user.diet, dish) &&
          matchesDiet(filters.diet, dish) &&
          !dish.allergens.some(allergen => excluded.has(allergen)) &&
          (
            filters.max_total === undefined ||
            dish.price <= filters.max_total
          ) &&
          (
            filters.max_eta_minutes === undefined ||
            dish.delivery_eta_minutes <= filters.max_eta_minutes
          ) &&
          (
            filters.min_spice === undefined ||
            dish.spice_level >= filters.min_spice
          ) &&
          (
            filters.max_spice === undefined ||
            dish.spice_level <= filters.max_spice
          )
        )
        .map(dish => ({
          dish,
          restaurantName: restaurant.name,
        }))
    )
    .filter(({ dish, restaurantName }) => {
      const key = `${restaurantName}|${dish.name}|${dish.price}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 6);

  if (!options.length) {
    if (filters.cuisine && request.category !== "dessert" && excluded.size) {
      return (
        `I could not find any eligible ${filters.cuisine} dishes ` +
        `that meet your allergy restrictions (${[...excluded].join(", ")}). ` +
        "I cannot recommend a dish that conflicts with those restrictions. " +
        "Would you like to explore a different cuisine without changing them?"
      );
    }

    return (
      "I could not find any matching eligible dishes in the catalogue " +
      "that meet your current restrictions. " +
      "Would you like to explore a different food category without changing your restrictions?"
    );
  }

  return [
    "Here are verified catalogue matches for your request:",
    "",
    ...options.map(({ dish, restaurantName }) =>
      `- **${dish.name}** - ${restaurantName} - INR ${dish.price} - ${dish.delivery_eta_minutes} min ETA`
    ),
    "",
    "Which option would you like to add to your cart?",
  ].join("\n");
}
