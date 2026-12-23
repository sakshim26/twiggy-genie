import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";

export type ProviderName = "gemini" | "groq";

export function getProvider(name: ProviderName) {
  if (name === "gemini") {
    const apiKey = process.env.GEMINI_API_KEY?.trim();

    if (!apiKey) {
      return null;
    }

    const modelId =
      process.env.GEMINI_MODEL?.trim() ||
      "gemini-3.1-flash-lite";

    const google = createGoogleGenerativeAI({
      apiKey,
    });

    return {
      name,
      modelId,
      model: google(modelId),
    };
  }

  const apiKey = process.env.GROQ_API_KEY?.trim();

  if (!apiKey) {
    return null;
  }

  const modelId =
    process.env.GROQ_MODEL?.trim() ||
    "openai/gpt-oss-120b";

  const groq = createGroq({
    apiKey,
  });

  return {
    name,
    modelId,
    model: groq(modelId),
  };
}

export function getConfiguredProviders() {
  return (["gemini", "groq"] as const)
    .map(getProvider)
    .filter(
      (
        provider
      ): provider is NonNullable<typeof provider> =>
        provider !== null
    );
}
