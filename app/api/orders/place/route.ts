import { requireUser } from "@/lib/auth/session";
import { placeOrder } from "@/lib/commerce/checkout";
import { placeOrderSchema } from "@/lib/schemas/commerce";
import { checkOrigin, handle, json, readJson } from "@/lib/utils/http";

export const runtime = "nodejs";

export function POST(request: Request) {
  return handle(async () => {
    checkOrigin(request);
    const user = await requireUser(request);
    const input = placeOrderSchema.parse(await readJson(request));

    return json(await placeOrder(user.id, input), 201);
  });
}
