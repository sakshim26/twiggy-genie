import { requireUser } from "@/lib/auth/session";
import { getMenu } from "@/lib/commerce/catalogue";
import { menuSchema } from "@/lib/schemas/commerce";
import { handle, json, readJson } from "@/lib/utils/http";

export const runtime = "nodejs";

export function POST(request: Request) {
  return handle(async () => {
    const user = await requireUser(request);
    const input = menuSchema.parse(await readJson(request));

    return json(await getMenu(user, input));
  });
}
