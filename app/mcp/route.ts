import {
  WebStandardStreamableHTTPServerTransport
} from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";

import { requireUser } from "@/lib/auth/session";
import { ApiError } from "@/lib/utils/http";
import { createTwiggyMcpServer } from "@/lib/mcp/server";

export const runtime = "nodejs";

function errorResponse(
  status: number,
  message: string,
  headers: Record<string, string> = {}
) {
  return Response.json(
    {
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message,
      },
      id: null,
    },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        ...headers,
      },
    }
  );
}

function originAllowed(request: Request): boolean {
  const origin = request.headers.get("origin");

  if (!origin) {
    return true;
  }

  const allowed = new Set<string>([
    new URL(request.url).origin,
    ...(process.env.MCP_ALLOWED_ORIGINS || "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
  ]);

  if (process.env.NODE_ENV === "development") {
    allowed.add("http://localhost:6274");
    allowed.add("http://127.0.0.1:6274");
  }

  return allowed.has(origin);
}

async function handleMcp(request: Request) {
  if (!originAllowed(request)) {
    return errorResponse(403, "Origin not allowed");
  }

  try {
    const user = await requireUser(request, true);

    if (request.method !== "POST") {
      return errorResponse(
        405,
        "This stateless MCP server supports POST requests",
        { Allow: "POST" }
      );
    }

    const server = createTwiggyMcpServer(user);

    const transport =
      new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });

    try {
      await server.connect(transport);
      return await transport.handleRequest(request);
    } finally {
      await server.close().catch(() => {});
    }
  } catch (error) {
    if (error instanceof ApiError) {
      return errorResponse(
        error.status,
        error.message,
        error.status === 401
          ? { "WWW-Authenticate": "Bearer" }
          : {}
      );
    }

    console.error(
      "MCP request failed:",
      error instanceof Error ? error.name : "UnknownError"
    );

    return errorResponse(500, "MCP request failed");
  }
}

export const POST = handleMcp;
export const GET = handleMcp;
export const DELETE = handleMcp;
