import {
  isVagueFoodRequest,
  parseEnglishDiscovery,
  processEnglishDiscovery,
} from "./english-discovery";
import {
  isContextSuggestionRequest,
  processContextSuggestions,
} from "./context-suggestions";
import {
  parseLocalizedDiscovery,
  processLocalizedDiscovery,
} from "./localized-discovery";
import {
  parseDelegatedRestaurant,
  processRestaurantOrder,
} from "./restaurant-order";

import { getDirectAllergyRefusal } from "./direct-allergy";
import { streamText } from "ai";

import type { UserProfile } from "@/lib/auth/session";
import { ApiError } from "@/lib/utils/http";

import { getConfiguredProviders } from "./providers";
import { GENIE_SYSTEM_PROMPT } from "./prompt";
import { extractRequestConstraints, isDelegatedOrder } from "./constraints";

import {
  beginTurn,
  finishTurn,
  releaseTurn,
  type PendingApproval,
  type ClaimedTurn,
} from "./state";

import {
  createMcpExecutor,
  type McpExecutor,
} from "./mcp-executor";

import { createAgentTools } from "./tools";
import { parseOrderAction, processOrderAction } from "./order-actions";
import { getOrderPreferences } from "@/lib/commerce/preferences";

import {
  isApproval,
  isDecline,
  createPending,
  emitPreview,
  describePreview,
  processApproval,
} from "./approval";

import type { EmitEvent } from "./events";


function logAgentError(
  label: string,
  error: unknown
) {
  if (process.env.NODE_ENV !== "development") {
    return;
  }

  const details = error as {
    name?: string;
    statusCode?: number;
    message?: string;
  };

  let message = details?.message || "Unknown error";

  const secrets = [
    process.env.GEMINI_API_KEY,
    process.env.GROQ_API_KEY,
    process.env.DATABASE_URL,
    process.env.DATABASE_URL_UNPOOLED,
  ];

  for (const secret of secrets) {
    if (secret) {
      message = message.split(secret).join("[REDACTED]");
    }
  }

  console.error(label, {
    name: details?.name,
    statusCode: details?.statusCode,
    message: message.slice(0, 500),
  });
}

import {
  parseQuantityChange,
  isPreviewRequest,
  processFastPath,
} from "./fast-paths";

interface RunOptions {
  user: UserProfile;
  token: string;
  baseUrl: string;
  message: string;
  emit: EmitEvent;
  signal?: AbortSignal;
}

export async function runGenieTurn({
  user,
  token,
  baseUrl,
  message,
  emit,
  signal,
}: RunOptions) {
  const started = performance.now();

  let turn: ClaimedTurn | null = null;
  let executor: McpExecutor | null = null;

  let text = "";
  let providerName = "none";
  let modelId = "none";
  let inputTokens = 0;
  let outputTokens = 0;

  function speak(value: string) {
    text += value;

    emit({
      type: "text_delta",
      delta: value,
    });
  }

  try {
    turn = await beginTurn(user.id);

    let pending: PendingApproval | null = null;
    let lastOrderId = turn.lastOrderId;

    const allergyRefusal = getDirectAllergyRefusal(
      message,
      user.allergens
    );
    const orderAction = parseOrderAction(message);

    if (isApproval(message)) {
      if (!turn.pending) {
        speak(
          "There is no active order preview to confirm. What would you like to order?"
        );
      } else {
        executor = await createMcpExecutor(
          baseUrl,
          token,
          emit
        );

        const result = await processApproval(
          turn.pending,
          executor,
          emit
        );

        pending = result.pending;

        lastOrderId =
          result.orderId ?? lastOrderId;

        speak(result.text);
      }
    } else if (allergyRefusal !== null) {
      speak(allergyRefusal);
    } else if (isContextSuggestionRequest(message)) {
      executor = await createMcpExecutor(
        baseUrl,
        token,
        emit
      );

      speak(
        await processContextSuggestions(
          user.city,
          user.budget,
          executor
        )
      );
    } else if (isVagueFoodRequest(message)) {
      speak("What type of food are you in the mood for?");
    } else if (parseEnglishDiscovery(message) !== null) {
      executor = await createMcpExecutor(
        baseUrl,
        token,
        emit
      );

      speak(
        await processEnglishDiscovery(
          parseEnglishDiscovery(message)!,
          user,
          executor
        )
      );
    } else if (parseLocalizedDiscovery(message) !== null) {
      executor = await createMcpExecutor(
        baseUrl,
        token,
        emit
      );

      const request = parseLocalizedDiscovery(message)!;

      speak(
        await processLocalizedDiscovery(
          request,
          executor
        )
      );
    } else if (parseDelegatedRestaurant(message) !== null) {
      executor = await createMcpExecutor(
        baseUrl,
        token,
        emit
      );

      const result = await processRestaurantOrder(
        parseDelegatedRestaurant(message)!,
        user.city,
        executor,
        emit
      );

      pending = result.pending;
      speak(result.text);
    } else if (
      isDecline(message) &&
      turn.pending
    ) {
      speak(
        "Okay, I will not place the order. Your cart is still available if you want to make changes."
      );
    } else if (orderAction) {
      executor = await createMcpExecutor(baseUrl, token, emit);

      const result = await processOrderAction(
        orderAction,
        user.id,
        lastOrderId,
        executor,
        emit
      );

      pending = result.pending;
      speak(result.text);

    } else if (
      parseQuantityChange(message) !== null ||
      isPreviewRequest(message)
    ) {
      executor = await createMcpExecutor(
        baseUrl,
        token,
        emit
      );

      const result = await processFastPath(
        message,
        executor,
        emit
      );

      pending = result.pending;

      speak(result.text);
    } else {
      const providers = getConfiguredProviders();

      if (providers.length === 0) {
        throw new ApiError(
          503,
          "NO_LLM_PROVIDER",
          "No language model is configured."
        );
      }

      executor = await createMcpExecutor(
        baseUrl,
        token,
        emit
      );

      const required =
        extractRequestConstraints(message);
      const delegated = isDelegatedOrder(message, required);
      let bufferedText = "";

      const agent = createAgentTools(
        executor,
        required,
        message,
        emit
      );

      const pastOrderPreferences =
        /\b(usual|favourite|favorite|previous|last order|again|repeat|reorder)\b/i
          .test(message)
          ? await getOrderPreferences(user.id).catch(() => [])
          : [];

      const context = {
        past_order_preferences: pastOrderPreferences,
        diet: user.diet,
        allergens: user.allergens,
        city: user.city,
        default_budget: user.budget,
        latest_order_id: lastOrderId,
        explicit_request_constraints: required,
      };

      const history = [
        ...turn.history,
        {
          role: "user" as const,
          content: message,
        },
      ];

      let completed = false;

      for (const provider of providers) {
        providerName = provider.name;
        modelId = provider.modelId;

        const writesBefore = executor.getMutationCount();

        emit({
          type: "status",
          message: "Genie is working on your request...",
        });

        try {
          const hasFallback =
            providers.length > 1 &&
            provider === providers[0];

          const providerTimeoutMs =
            hasFallback ? 35000 : 45000;

          const providerDeadline =
            AbortSignal.timeout(providerTimeoutMs);

          const providerSignal = signal
            ? AbortSignal.any([
                signal,
                providerDeadline,
              ])
            : providerDeadline;

          const result = streamText({
            model: provider.model,

            system:
              GENIE_SYSTEM_PROMPT +
              "\nAuthenticated context:\n" +
              JSON.stringify(context) +
              "\nThe controller will display the final verified preview.",

            messages: history,

            tools: agent.tools,

            stopWhen: ({ steps }) =>
              steps.length >= 6 ||
              agent.getPreview() !== null,

            maxOutputTokens: 1024,
            maxRetries: 0,
            abortSignal: providerSignal,
          });

          for await (const part of result.fullStream) {
            if (part.type === "text-delta") {
              if (delegated) {
                bufferedText += part.text;
              } else {
                speak(part.text);
              }
            }

            if (part.type === "error") {
              throw part.error;
            }

            if (part.type === "abort") {
              throw new Error(
                "Language model request aborted"
              );
            }
          }

          const usage = await result.totalUsage;

          inputTokens += usage.inputTokens ?? 0;
          outputTokens += usage.outputTokens ?? 0;

          completed = true;
          break;
        } catch (error) {
          logAgentError("GENIE PROVIDER ERROR", error);
          if (signal?.aborted) {
            throw error;
          }

          if (
            agent.getPreview() ||
            agent.hasCartChanged()
          ) {
            speak(
              "\n\nThe model was interrupted. I will show your current verified cart for review."
            );

            completed = true;
            break;
          }

          const noWritesAttempted =
            executor.getMutationCount() ===
              writesBefore;

          if (!noWritesAttempted) {
            throw error;
          }

          if (delegated) {
            const selected =
              await agent.tryDelegatedSelection();

            if (selected) {
              bufferedText = "";

              speak(
                "I selected " +
                selected.name +
                " for you from the verified matching options."
              );

              completed = true;
              break;
            }
          }

          if (text.length > 0) {
            throw error;
          }

          bufferedText = "";

          emit({
            type: "status",
            message:
              "Trying another available language model...",
          });
        }
      }

      if (!completed) {
        throw new Error(
          "All configured language models failed"
        );
      }

      if (delegated) {
        const selected =
          await agent.tryDelegatedSelection();

        if (selected) {
          speak(
            `I selected ${selected.name} for you based on your preferences and the available matching options.`
          );
        } else if (
          !agent.getPreview() &&
          !agent.hasCartChanged() &&
          bufferedText.trim()
        ) {
          speak(bufferedText);
        }
      }

      if (
        !agent.getPreview() &&
        agent.hasCartChanged()
      ) {
        const result =
          await agent.preparePreview();

        if (!result.ok) {
          speak(
            "\n\nI could not prepare the order: " +
            result.message
          );
        }
      }

      const preview = agent.getPreview();

      if (preview) {
        pending = createPending(preview);

        emitPreview(
          preview,
          pending,
          emit
        );

        speak(
          "\n\n" + describePreview(preview)
        );
      }

      if (!text.trim()) {
        speak(
          "What would you like me to help you order?"
        );
      }
    }

    await finishTurn(
      user.id,
      turn.runId,
      {
        history: [
          ...turn.history,
          {
            role: "user",
            content: message,
          },
          {
            role: "assistant",
            content: text,
          },
        ],
        pending,
        lastOrderId,
      }
    );
  } catch (error) {
    logAgentError("GENIE CONTROLLER ERROR", error);
    if (turn) {
      await releaseTurn(
        user.id,
        turn.runId
      ).catch(() => {});
    }

    emit({
      type: "error",
      message:
        error instanceof ApiError
          ? error.message
          : "Genie could not finish this request. Please check your cart and order history before trying again.",
    });
  } finally {
    if (executor) {
      await executor.close().catch(() => {});
    }

    emit({
      type: "metrics",

      provider: providerName,
      model: modelId,

      input_tokens: inputTokens,
      output_tokens: outputTokens,

      tool_calls:
        executor?.getCallCount() ?? 0,

      latency_ms: Math.round(
        performance.now() - started
      ),
    });
  }
}











