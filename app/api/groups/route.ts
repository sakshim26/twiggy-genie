import { requireUser } from "@/lib/auth/session";

import {
  checkOrigin,
  handle,
  json,
  readJson,
} from "@/lib/utils/http";

import {
  groupActionSchema,
  groupIdSchema,
} from "@/lib/groups/schemas";

import {
  listGroups,
  getGroup,
  createGroup,
  joinGroup,
  searchGroup,
  setGroupItem,
  rotateGroupInvitation,
  cancelGroup,
  leaveGroup,
  transferGroupToCart,
} from "@/lib/groups/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handle(async () => {
    const user = await requireUser(request);

    const url = new URL(request.url);

    const groupId = url.searchParams.get(
      "group_id"
    );

    if (groupId !== null) {
      return json(
        await getGroup(
          user.id,
          groupIdSchema.parse(groupId)
        )
      );
    }

    return json(await listGroups(user.id));
  });
}

export function POST(request: Request) {
  return handle(async () => {
    await checkOrigin(request);

    const user = await requireUser(request);

    const input = groupActionSchema.parse(
      await readJson(request)
    );

    switch (input.action) {
      case "create":
        return json(
          await createGroup(
            user.id,
            input.title,
            input.max_total
          )
        );

      case "join":
        return json(
          await joinGroup(
            user.id,
            input.invite_code
          )
        );

      case "search":
        return json(
          await searchGroup(
            user.id,
            input.group_id,
            input.query
          )
        );

      case "set_item":
        return json(
          await setGroupItem(
            user.id,
            input.group_id,
            input.dish_id,
            input.quantity
          )
        );

      case "invite":
        return json(
          await rotateGroupInvitation(
            user.id,
            input.group_id
          )
        );

      case "cancel":
        return json(
          await cancelGroup(
            user.id,
            input.group_id
          )
        );

      case "leave":
        return json(
          await leaveGroup(
            user.id,
            input.group_id
          )
        );

      case "transfer":
        return json(
          await transferGroupToCart(
            user.id,
            input.group_id
          )
        );
    }
  });
}
