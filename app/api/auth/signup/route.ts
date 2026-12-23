import { signup } from "@/lib/auth/service";
import { signupSchema } from "@/lib/schemas/profile";
import { sessionCookie } from "@/lib/auth/session";
import { checkOrigin, handle, json, readJson } from "@/lib/utils/http";

export const runtime = "nodejs";

export function POST(request: Request) {
  return handle(async () => {
    checkOrigin(request);

    const input = signupSchema.parse(await readJson(request));
    const { user, token } = await signup(input);

    return json(
      { user },
      201,
      { "Set-Cookie": sessionCookie(request, token) }
    );
  });
}
