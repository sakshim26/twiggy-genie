import assert from "node:assert/strict";
import { generateText, tool } from "ai";
import { z } from "zod";

import {
  getConfiguredProviders,
} from "../lib/agent/providers";

async function main() {
  const providers = getConfiguredProviders();

  assert.ok(
    providers.length > 0,
    "No LLM providers configured in .env.local"
  );

  let passed = 0;

  for (const provider of providers) {
    let executed = false;

    try {
      const started = performance.now();

      const result = await generateText({
        model: provider.model,

        prompt:
          "Call the check_service tool with service set to twiggy.",

        tools: {
          check_service: tool({
            description:
              "Check whether a named service is operational.",

            inputSchema: z.object({
              service: z.string(),
            }),

            execute: async ({ service }) => {
              assert.equal(service.toLowerCase(), "twiggy");

              executed = true;

              return {
                service,
                status: "operational",
              };
            },
          }),
        },

        toolChoice: {
          type: "tool",
          toolName: "check_service",
        },

        maxOutputTokens: 1024,
        maxRetries: 0,
      });

      assert.ok(executed, "Model did not execute the tool");

      passed++;

      console.log(
        `PASS: ${provider.name} (${provider.modelId})`
      );

      console.log(
        `Latency: ${Math.round(performance.now() - started)} ms`
      );

      console.log("Usage:", JSON.stringify(result.usage));
    } catch (error) {
      const details = error as {
        name?: string;
        statusCode?: number;
      };

      console.log(
        `FAIL: ${provider.name} (${provider.modelId})`
      );

      console.log(
        "Error:",
        details.name || "UnknownError",
        "HTTP status:",
        details.statusCode || "unavailable"
      );
    }
  }

  assert.ok(
    passed > 0,
    "No configured LLM provider passed the tool-calling test"
  );

  console.log(`\n${passed} provider(s) ready for Genie`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
