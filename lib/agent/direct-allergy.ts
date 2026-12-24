import { nameIndicatedAllergens } from "@/lib/guardrails/policy";
import { normalizeAllergens } from "@/lib/schemas/profile";

export function getDirectAllergyRefusal(
  message: string,
  profileAllergens: string[]
): string | null {
  const text = message
    .normalize("NFKC")
    .replace(/[\u2018\u2019]/g, "'")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

  // Questions and complex requests remain with the normal agent.
  if (text.includes("?") || text.length > 160) {
    return null;
  }

  const cleaned = text.replace(/[.!]+$/, "");

  const explicit = cleaned.match(
    /^(?:please\s+)?(?:order(?:\s+me)?|get\s+me|give\s+me|i\s+want|i\s+would\s+like|i'd\s+like|i'll\s+have|i\s+will\s+have|add)\s+(.+)$/
  );

  let dishName = explicit?.[1];

  if (!dishName && /\s+please$/.test(cleaned)) {
    dishName = cleaned.replace(/\s+please$/, "");
  }

  if (!dishName) return null;

  dishName = dishName
    .replace(/\s+please$/, "")
    .trim();

  // Do not interpret exclusions, substitutions or multi-item
  // requests as requests to consume the named allergen.
  if (
    /\b(no|not|without|avoid|exclude|free|allergy|allergic|allergen|intolerance|alternative|instead|substitute|substitution|remove|swap|replace|except|from|and|or|but)\b/i.test(
      dishName
    )
  ) {
    return null;
  }

  const restricted = new Set(
    normalizeAllergens(profileAllergens)
  );

  const conflicts = nameIndicatedAllergens(dishName)
    .filter(allergen => restricted.has(allergen));

  if (!conflicts.length) {
    return null;
  }

  const names = [...new Set(conflicts)]
    .map(allergen => allergen.replace("_", " "))
    .join(", ");

  return (
    `I can't add that requested dish because its name indicates ${names}, ` +
    `which conflicts with the allergen restrictions in your profile. ` +
    `Would you like me to search for a compatible alternative instead?`
  );
}
