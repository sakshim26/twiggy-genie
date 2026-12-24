import { getDiningContext } from "@/lib/context/dining";
import { searchOutputSchema } from "@/lib/mcp/schemas";

import type { McpExecutor } from "./mcp-executor";

export function isContextSuggestionRequest(
  message: string
): boolean {
  const text = message
    .normalize("NFKC")
    .toLowerCase()
    .trim()
    .replace(/[.!?]+$/g, "");

  return new Set([
    "suggest food for the current time and weather",
    "suggest food for this weather",
    "suggest a meal for this weather",
    "what should i eat right now",
    "suggest food for right now",
  ]).has(text);
}

export async function processContextSuggestions(
  city: string,
  budget: number,
  executor: McpExecutor
): Promise<string> {
  const context = await getDiningContext(city);

  const options: Array<{
    id: string;
    name: string;
    restaurant: string;
    price: number;
    rating: number;
    eta: number;
  }> = [];

  const seen = new Set<string>();

  let successfulSearches = 0;

  for (const query of context.theme.queries) {
    const result = await executor.call(
      "search_restaurants",
      {
        query,
        max_price: budget,
        limit: 4,
        dishes_per_restaurant: 3,
      }
    );

    if (!result.ok) continue;

    successfulSearches++;

    const data = searchOutputSchema.parse(result.data);

    let matchesForQuery = 0;

    for (const restaurant of data.restaurants) {
      if (matchesForQuery >= 2) break;
      if (
        !restaurant.is_open ||
        restaurant.city.toLowerCase() !== city.toLowerCase()
      ) {
        continue;
      }

      for (const dish of restaurant.dishes) {
        if (matchesForQuery >= 2) break;

        const optionKey =
          `${restaurant.id}:${dish.name.toLowerCase().trim()}`;
        if (
          seen.has(optionKey) ||
          !dish.orderable ||
          dish.restaurant_id !== restaurant.id ||
          !dish.name.toLowerCase().includes(
            query.toLowerCase()
          ) ||
          dish.price > budget
        ) {
          continue;
        }

        seen.add(optionKey);
        matchesForQuery++;

        options.push({
          id: dish.id,
          name: dish.name,
          restaurant: restaurant.name,
          price: dish.price,
          rating: dish.rating,
          eta: dish.delivery_eta_minutes,
        });
      }
    }


  }

  const contextLine = context.weather
    ? `${city}: approximately ${Math.round(context.weather.temperature_c)} degrees Celsius, ${context.weather.condition.toLowerCase()}. It is ${context.period} time.`
    : `It is ${context.period} time in ${city}. Current weather is unavailable, so I am using the local time.`;

  if (!successfulSearches) {
    return (
      contextLine +
      "\n\nI could not verify suitable catalogue options right now. Please try again."
    );
  }

  if (options.length === 0) {
    return (
      contextLine +
      `\n\nI couldn't find eligible ${context.theme.label.toLowerCase()} options within your INR ${budget} budget. Would you like me to explore another food category?`
    );
  }

  options.sort(
    (a, b) =>
      b.rating - a.rating ||
      a.eta - b.eta ||
      a.price - b.price
  );

  return [
    contextLine,
    "",
    `**${context.theme.label}**`,
    "",
    ...options.slice(0, 6).map(
      option =>
        `- **${option.name}** - ${option.restaurant} - INR ${option.price} - ${option.eta} min`
    ),
    "",
    "These options match your current profile and budget.",
    "Which one would you like to add to your cart?",
    ...(context.weather
      ? ["", "Weather data: Open-Meteo."]
      : []),
  ].join("\n");
}

