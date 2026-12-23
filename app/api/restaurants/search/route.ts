import { requireUser } from "@/lib/auth/session";
import { searchRestaurants } from "@/lib/commerce/catalogue";
import { searchSchema } from "@/lib/schemas/commerce";
import { handle, json, readJson } from "@/lib/utils/http";

export const runtime = "nodejs";

export function POST(request: Request) {
  return handle(async () => {
    const user = await requireUser(request);
    const filters = searchSchema.parse(await readJson(request));

    return json(await searchRestaurants(user, filters));
  });
}
