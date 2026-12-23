import { requireUser } from "@/lib/auth/session";
import { cancelOrder } from "@/lib/commerce/orders";
import { orderIdSchema } from "@/lib/schemas/commerce";
import { checkOrigin, handle, json, readJson } from "@/lib/utils/http";

export const runtime = "nodejs";

export function POST(request: Request) {
  return handle(async () => {
    checkOrigin(request);
    const user = await requireUser(request);
    const input = orderIdSchema.parse(await readJson(request));

    return json(await cancelOrder(user.id, input.order_id));
  });
}
