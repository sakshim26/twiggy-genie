import { createEvalUser } from "@/lib/auth/service";
import { evalProfileSchema } from "@/lib/schemas/profile";
import { handle, json, readJson } from "@/lib/utils/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return handle(async () => {
    const profile = evalProfileSchema.parse(
      await readJson(request)
    );

    const token = await createEvalUser(profile);

    return json({ token });
  });
}
