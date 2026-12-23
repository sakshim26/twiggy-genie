import { requireUser, issueSession } from "@/lib/auth/session";
import { withDb } from "@/lib/db";
import { checkOrigin, handle, json } from "@/lib/utils/http";

export const runtime = "nodejs";

export function POST(request: Request) {
  return handle(async () => {
    checkOrigin(request);

    const user = await requireUser(request);

    const token = await withDb(
      client => issueSession(client, user.id)
    );

    return json({ token });
  });
}
