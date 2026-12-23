import { login } from "@/lib/auth/service";
import { loginSchema } from "@/lib/schemas/profile";
import { sessionCookie } from "@/lib/auth/session";
import { checkOrigin, handle, json, readJson } from "@/lib/utils/http";

export const runtime = "nodejs";

export function POST(request: Request) {
  return handle(async () => {
    checkOrigin(request);

    const input = loginSchema.parse(await readJson(request));
    const { user, token } = await login(input.email, input.password);

    return json(
      { user },
      200,
      { "Set-Cookie": sessionCookie(request, token) }
    );
  });
}
