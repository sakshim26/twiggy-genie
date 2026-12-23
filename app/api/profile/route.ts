import { requireUser } from "@/lib/auth/session";
import { updateProfile } from "@/lib/auth/service";
import { profilePatchSchema } from "@/lib/schemas/profile";
import { checkOrigin, handle, json, readJson } from "@/lib/utils/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handle(async () => {
    const user = await requireUser(request);
    return json({ user });
  });
}

export function PATCH(request: Request) {
  return handle(async () => {
    checkOrigin(request);

    const user = await requireUser(request);

    const patch = profilePatchSchema.parse(
      await readJson(request)
    );

    return json(await updateProfile(user.id, patch));
  });
}
