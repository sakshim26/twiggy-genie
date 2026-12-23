import { requireUser } from "@/lib/auth/session";
import { viewCart, mutateCart } from "@/lib/commerce/cart";
import { cartMutationSchema } from "@/lib/schemas/commerce";
import { checkOrigin, handle, json, readJson } from "@/lib/utils/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handle(async () => {
    const user = await requireUser(request);
    return json(await viewCart(user.id));
  });
}

export function POST(request: Request) {
  return handle(async () => {
    checkOrigin(request);
    const user = await requireUser(request);

    const input = cartMutationSchema.parse(
      await readJson(request)
    );

    return json(await mutateCart(user.id, input));
  });
}
