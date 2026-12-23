import { randomUUID } from "node:crypto";

import { connectTwiggyMcp } from "@/lib/mcp/client";
import type { EmitEvent } from "./events";

export type McpToolName =
  | "search_restaurants"
  | "get_menu"
  | "add_to_cart"
  | "view_cart"
  | "preview_order"
  | "place_order"
  | "track_order"
  | "cancel_order";

export type McpOutcome =
  | {
      ok: true;
      data: Record<string, unknown>;
    }
  | {
      ok: false;
      code: string;
      message: string;
    };

function summarize(
  name: McpToolName,
  data: Record<string, unknown>
): string {
  if (name === "search_restaurants") {
    const count = Array.isArray(data.restaurants)
      ? data.restaurants.length
      : 0;

    return `${count} matching restaurants`;
  }

  if (name === "get_menu") {
    const count = Array.isArray(data.dishes)
      ? data.dishes.length
      : 0;

    return `${count} matching dishes`;
  }

  if (
    name === "add_to_cart" ||
    name === "view_cart"
  ) {
    return `Cart total: INR ${data.total}`;
  }

  if (name === "preview_order") {
    return "Order preview generated";
  }

  return typeof data.status === "string"
    ? `Order status: ${data.status}`
    : "Completed";
}

export async function createMcpExecutor(
  baseUrl: string,
  token: string,
  emit: EmitEvent
) {
  const client = await connectTwiggyMcp(
    baseUrl,
    token
  );

  let callCount = 0;
  let mutationCount = 0;

  async function call(
    name: McpToolName,
    args: Record<string, unknown> = {}
  ): Promise<McpOutcome> {
    const id = randomUUID();
    const started = performance.now();

    callCount++;
    if (["add_to_cart", "preview_order", "place_order", "cancel_order"].includes(name)) {
      mutationCount++;
    }

    const safeArgs = { ...args };

    delete safeArgs.confirmation_id;

    emit({
      type: "tool_call",
      id,
      name,
      args: safeArgs,
    });

    function fail(
      code: string,
      message: string
    ): McpOutcome {
      emit({
        type: "tool_result",
        id,
        name,
        ok: false,
        duration_ms: Math.round(
          performance.now() - started
        ),
        summary: message,
      });

      return {
        ok: false,
        code,
        message,
      };
    }

    try {
      const result = await client.callTool({
        name,
        arguments: args,
      });

      if (result.isError) {
        const content = result.content as
          | Array<{ type: string; text?: string }>
          | undefined;

        const message = content?.find(
          (item) => item.type === "text"
        )?.text;

        try {
          const error = JSON.parse(message || "{}");

          return fail(
            error.code || "TOOL_ERROR",
            error.message || "Tool execution rejected"
          );
        } catch {
          return fail(
            "TOOL_ERROR",
            "Tool execution rejected"
          );
        }
      }

      const data = result.structuredContent as
        | Record<string, unknown>
        | undefined;

      if (!data) {
        return fail(
          "INVALID_RESPONSE",
          "Tool returned no structured data"
        );
      }

      emit({
        type: "tool_result",
        id,
        name,
        ok: true,
        duration_ms: Math.round(
          performance.now() - started
        ),
        summary: summarize(name, data),
      });

      return { ok: true, data };
    } catch {
      return fail(
        "MCP_CONNECTION_ERROR",
        "The commerce tool could not be completed"
      );
    }
  }

  return {
    call,
    getCallCount: () => callCount,
    getMutationCount: () => mutationCount,
    close: () => client.close(),
  };
}

export type McpExecutor = Awaited<
  ReturnType<typeof createMcpExecutor>
>;

