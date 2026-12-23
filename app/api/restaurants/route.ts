import { requireUser } from "@/lib/auth/session";
import { searchRestaurants } from "@/lib/commerce/catalogue";
import { handle, json } from "@/lib/utils/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handle(async () => {
    const user = await requireUser(request);
    return json(await searchRestaurants(user, {}));
  });
}
