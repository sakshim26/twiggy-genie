import { requireUser } from "@/lib/auth/session";
import { handle, json } from "@/lib/utils/http";
import { getDiningContext } from "@/lib/context/dining";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handle(async () => {
    const user = await requireUser(request);

    return json(
      await getDiningContext(user.city)
    );
  });
}
