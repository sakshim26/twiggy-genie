import { requireUser } from "@/lib/auth/session";
import { trackOrder } from "@/lib/commerce/orders";
import { orderIdSchema } from "@/lib/schemas/commerce";
import { handle, json, readJson } from "@/lib/utils/http";

export const runtime = "nodejs";

export function POST(request: Request) {
  return handle(async () => {
    const user = await requireUser(request);
    const input = orderIdSchema.parse(await readJson(request));

    return json(await trackOrder(user.id, input.order_id));
  });
}
