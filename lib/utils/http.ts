import { ZodError } from "zod";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function json(
  data: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

export async function readJson(request: Request) {
  const body = await request.text();

  if (body.length > 16384) {
    throw new ApiError(413, "BODY_TOO_LARGE", "Request is too large");
  }

  try {
    return JSON.parse(body);
  } catch {
    throw new ApiError(400, "INVALID_JSON", "Invalid JSON body");
  }
}

export function checkOrigin(request: Request) {
  const origin = request.headers.get("origin");

  if (origin && origin !== new URL(request.url).origin) {
    throw new ApiError(
      403,
      "INVALID_ORIGIN",
      "Cross-origin request rejected"
    );
  }
}

export async function handle(
  action: () => Promise<Response>
): Promise<Response> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof ApiError) {
      return json({
        error: error.code,
        message: error.message,
      }, error.status);
    }

    if (error instanceof ZodError) {
      return json({
        error: "VALIDATION_ERROR",
        issues: error.issues.map(issue => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      }, 400);
    }

    console.error("Unexpected API error", {
      name: error instanceof Error ? error.name : "Unknown",
      code: (error as { code?: string })?.code,
    });

    return json({
      error: "INTERNAL_ERROR",
      message: "An unexpected server error occurred",
    }, 500);
  }
}
