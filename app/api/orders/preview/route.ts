import { requireUser } from "@/lib/auth/session";
import { previewOrder } from "@/lib/commerce/checkout";
import { previewOrderSchema } from "@/lib/schemas/commerce";
import { checkOrigin, handle, json, readJson } from "@/lib/utils/http";

export const runtime = "nodejs";

export function POST(request: Request) {
  return handle(async () => {
    checkOrigin(request);
    const user = await requireUser(request);
    const input = previewOrderSchema.parse(await readJson(request));

    return json(await previewOrder(user.id, input));
  });
}
