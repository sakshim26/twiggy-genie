import { z } from "zod";

import {
  requireUser,
  readToken,
} from "@/lib/auth/session";

import {
  ApiError,
  checkOrigin,
  handle,
  json,
  readJson,
} from "@/lib/utils/http";

import {
  getConversation,
} from "@/lib/agent/state";

import {
  runGenieTurn,
} from "@/lib/agent/controller";

import type {
  GenieEvent,
} from "@/lib/agent/events";

export const runtime = "nodejs";
export const maxDuration = 120;

const chatInputSchema = z.object({
  message: z.string()
    .trim()
    .min(1)
    .max(2000),
}).strict();

function getBaseUrl() {
  const configured =
    process.env.APP_BASE_URL?.trim();

  if (!configured) {
    if (process.env.NODE_ENV === "production") {
      throw new ApiError(
        503,
        "MISSING_BASE_URL",
        "Application base URL is not configured"
      );
    }

    return "http://localhost:3000";
  }

  const url = new URL(configured);

  if (
    process.env.NODE_ENV === "production" &&
    url.protocol !== "https:"
  ) {
    throw new ApiError(
      503,
      "INVALID_BASE_URL",
      "Production requires an HTTPS base URL"
    );
  }

  return url.origin;
}

export async function GET(request: Request) {
  return handle(async () => {
    const user = await requireUser(request);

    const state = await getConversation(
      user.id
    );

    return json({
      messages: state.history,

      pending: state.pending
        ? {
            stage: state.pending.stage,
            total: state.pending.total,
            expires_at:
              state.pending.expires_at,
            requires_budget_confirmation:
              state.pending.requires_budget_confirmation,
            requires_high_value_confirmation:
              state.pending.requires_high_value_confirmation,
          }
        : null,

      last_order_id: state.lastOrderId,
    });
  });
}

export async function POST(request: Request) {
  return handle(async () => {
    await checkOrigin(request);

    const user = await requireUser(request);

    const token = await readToken(request);

    if (!token) {
      throw new ApiError(
        401,
        "UNAUTHORIZED",
        "Authentication required"
      );
    }

    const input = chatInputSchema.parse(
      await readJson(request)
    );

    const baseUrl = getBaseUrl();
    const encoder = new TextEncoder();
    const cancellation = new AbortController();

    const signal = AbortSignal.any([
      request.signal,
      cancellation.signal,
      AbortSignal.timeout(105000),
    ]);

    let closed = false;

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        function emit(event: GenieEvent) {
          if (closed) {
            return;
          }

          try {
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify(event)}\n\n`
              )
            );
          } catch {
            closed = true;
            cancellation.abort();
          }
        }

        void (async () => {
          try {
            await runGenieTurn({
              user,
              token,
              baseUrl,
              message: input.message,
              emit,
              signal,
            });
          } catch {
            emit({
              type: "error",
              message:
                "The chat request could not be completed."
            });
          } finally {
            emit({ type: "done" });

            if (!closed) {
              closed = true;
              controller.close();
            }
          }
        })();
      },

      cancel() {
        closed = true;
        cancellation.abort();
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type":
          "text/event-stream; charset=utf-8",
        "Cache-Control":
          "no-cache, no-store, no-transform",
        "X-Accel-Buffering": "no",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}
