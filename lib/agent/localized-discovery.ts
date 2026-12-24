import { searchOutputSchema } from "@/lib/mcp/schemas";
import type { OrderConstraints } from "@/lib/schemas/commerce";

import type { McpExecutor } from "./mcp-executor";

import { normalizeHinglishText } from "./hinglish";
import { extractRequestConstraints } from "./constraints";

interface DiscoveryRequest {
  constraints: OrderConstraints;
  minSpice?: number;
  maxSpice?: number;
  hindi: boolean;
}

export function parseLocalizedDiscovery(
  message: string
): DiscoveryRequest | null {
  const original = message
    .normalize("NFKC")
    .toLowerCase();

  const hindi = /[\u0900-\u097F]/.test(original);

  const localized =
    hindi ||
    /\b(?:mujhe|chahiye|chaahiye|dikhao|batao|khana|khaana)\b/.test(
      original
    );

  if (!localized) return null;

  const text = normalizeHinglishText(message);

  if (!/\b(?:food|meal)\b/.test(text)) {
    return null;
  }

  // Specific non-vegetarian requests need semantic
  // interpretation rather than generic recommendations.
  if (/\b(?:non[- ]?veg|non[- ]?vegetarian|eggetarian)\b/.test(text)) {
    return null;
  }

  const constraints = extractRequestConstraints(message);

  const mild = /\bmild\b/.test(text);
  const spicy = !mild && /\bspicy\b/.test(text);

  if (
    Object.keys(constraints).length === 0 &&
    !mild &&
    !spicy
  ) {
    return null;
  }

  // Only handle requests composed entirely of known
  // discovery language and supported constraints.
  // Named dishes, restaurants and cart operations
  // continue through the ordinary agent.
  const remaining = text
    .replace(
      /\b(?:(?:within|in|under)\s+)?\d{1,3}\s*(?:minutes?|mins?)(?:\s+(?:mein|me|ke andar|tak))?\b/g,
      " "
    )
    .replace(
      /\b(?:under|below|less than|within|up to|at most|budget(?:\s+of|\s+is)?|max(?:imum)?)\s*[:=]?\s*(?:₹|rs\.?|inr)?\s*\d[\d,]*(?:\s+rupees?)?/g,
      " "
    )
    .replace(
      /\b(?:no|without|avoid|exclude|allergic to|free of)\s+(?:peanuts?|tree[ -]?nuts?|dairy|gluten|soy|eggs?|shellfish)\b/g,
      " "
    )
    .replace(
      /\b(?:mujhe|chahiye|dikhao|batao|please|some|something|food|meal|vegetarian|veg|jain|spicy|mild|and|a|an|ka)\b/g,
      " "
    )
    .replace(/[\s.,!?।-]/gu, "");

  if (remaining.length > 0) {
    return null;
  }

  return {
    constraints,
    minSpice: spicy ? 3 : undefined,
    maxSpice: mild ? 2 : undefined,
    hindi,
  };
}

export async function processLocalizedDiscovery(
  request: DiscoveryRequest,
  executor: McpExecutor
): Promise<string> {
  const result = await executor.call(
    "search_restaurants",
    {
      ...request.constraints,
      min_spice: request.minSpice,
      max_spice: request.maxSpice,
      limit: 4,
      dishes_per_restaurant: 3,
    }
  );

  if (!result.ok) {
    return request.hindi
      ? "अभी खाने के विकल्प खोजने में समस्या हुई। कृपया दोबारा कोशिश करें।"
      : "Abhi food options search karne mein problem hui. Please dobara try karein.";
  }

  const search = searchOutputSchema.parse(result.data);

  const options = search.restaurants
    .filter(restaurant => restaurant.is_open)
    .flatMap(restaurant =>
      restaurant.dishes
        .filter(dish =>
          dish.orderable &&
          dish.restaurant_id === restaurant.id
        )
        .map(dish => ({
          dish,
          restaurantName: restaurant.name,
        }))
    )
    .sort(
      (a, b) =>
        b.dish.rating - a.dish.rating ||
        a.dish.delivery_eta_minutes -
          b.dish.delivery_eta_minutes ||
        a.dish.price - b.dish.price
    )
    .slice(0, 6);

  if (options.length === 0) {
    return request.hindi
      ? "आपकी शर्तों के अनुसार कोई उपयुक्त विकल्प नहीं मिला। क्या आप किसी अन्य प्रकार का खाना देखना चाहेंगे?"
      : "Aapki preferences aur restrictions ke hisaab se matching dish nahi mili. Kya aap koi aur cuisine try karna chahenge?";
  }

  const lines = options.map(
    ({ dish, restaurantName }) =>
      `- **${dish.name}** - ${restaurantName} - INR ${dish.price} - ${dish.delivery_eta_minutes} min`
  );

  return [
    request.hindi
      ? "आपकी पसंद के अनुसार ये विकल्प मिले हैं:"
      : "Aapki preferences ke hisaab se ye matching options mile hain:",
    "",
    ...lines,
    "",
    request.hindi
      ? "आप इनमें से कौन सा खाना कार्ट में जोड़ना चाहेंगे?"
      : "Inmein se kaunsa option cart mein add karna chahenge?",
  ].join("\n");
}
