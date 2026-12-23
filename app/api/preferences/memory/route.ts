import { requireUser } from "@/lib/auth/session";
import { getOrderPreferences } from "@/lib/commerce/preferences";
import { handle, json } from "@/lib/utils/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handle(async () => {
    const user = await requireUser(request);

    return json({
      preferences: await getOrderPreferences(user.id),
    });
  });
}
