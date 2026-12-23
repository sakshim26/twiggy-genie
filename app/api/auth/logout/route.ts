import { revokeSession, clearSessionCookie } from "@/lib/auth/session";
import { checkOrigin, handle, json } from "@/lib/utils/http";

export const runtime = "nodejs";

export function POST(request: Request) {
  return handle(async () => {
    checkOrigin(request);
    await revokeSession(request);

    return json(
      { success: true },
      200,
      { "Set-Cookie": clearSessionCookie(request) }
    );
  });
}
