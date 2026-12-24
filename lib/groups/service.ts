import { randomBytes } from "node:crypto";
import type { Client } from "pg";

import { withDb, withTransaction } from "@/lib/db";

import {
  hashToken,
  PROFILE_COLUMNS,
  type UserProfile,
} from "@/lib/auth/session";

import { ApiError } from "@/lib/utils/http";

import {
  DISH_SELECT,
  findDish,
  publicDish,
} from "@/lib/commerce/catalogue";

import {
  assertCheckoutAllowed,
  getCartSnapshot,
  lockCart,
  mergeConstraints,
  type CartRow,
} from "@/lib/commerce/cart";

import { policyIssues } from "@/lib/guardrails/policy";
import type { CatalogueDish } from "@/lib/commerce/types";

interface GroupRow {
  id: string;
  host_user_id: string;
  title: string;
  city: string;
  max_total: number;
  status: "OPEN" | "TRANSFERRED" | "CANCELLED";
  expires_at: Date;
  created_at: Date;
  transferred_at: Date | null;
}

type GroupItemRow = CatalogueDish & {
  contributor_id: string;
  quantity: number;
};

const GROUP_COLUMNS = `
  g.id, g.host_user_id, g.title, g.city,
  g.max_total, g.status, g.expires_at,
  g.created_at, g.transferred_at
`;

function inviteCode() {
  return randomBytes(32).toString("base64url");
}

function groupStatus(group: GroupRow) {
  return (
    group.status === "OPEN" &&
    group.expires_at.getTime() <= Date.now()
  )
    ? "EXPIRED" as const
    : group.status;
}

function summary(group: GroupRow, userId: string) {
  return {
    id: group.id,
    title: group.title,
    city: group.city,
    max_total: group.max_total,
    status: groupStatus(group),
    is_host: group.host_user_id === userId,
    expires_at: group.expires_at.toISOString(),
    created_at: group.created_at.toISOString(),
    transferred_at:
      group.transferred_at?.toISOString() ?? null,
  };
}

export type GroupSummary = ReturnType<typeof summary>;

function assertOpen(group: GroupRow) {
  if (groupStatus(group) !== "OPEN") {
    throw new ApiError(
      409,
      "GROUP_CLOSED",
      "This group is closed or its invitation has expired."
    );
  }
}

function assertHost(group: GroupRow, userId: string) {
  if (group.host_user_id !== userId) {
    throw new ApiError(
      403,
      "HOST_REQUIRED",
      "Only the group host can perform this action."
    );
  }
}

async function lockMemberGroup(
  client: Client,
  groupId: string,
  userId: string
): Promise<GroupRow> {
  const result = await client.query<GroupRow>(
    `SELECT ${GROUP_COLUMNS}
     FROM group_orders g
     JOIN group_members m ON m.group_id = g.id
     WHERE g.id = $1 AND m.user_id = $2
     FOR UPDATE OF g`,
    [groupId, userId]
  );

  const group = result.rows[0];

  if (!group) {
    throw new ApiError(
      404,
      "GROUP_NOT_FOUND",
      "Group not found or you are not a member."
    );
  }

  return group;
}

async function loadMembers(
  client: Client,
  groupId: string,
  lock: boolean,
  additionalUserId: string | null = null
): Promise<UserProfile[]> {
  const result = await client.query<UserProfile>(
    `SELECT ${PROFILE_COLUMNS}
     FROM users
     WHERE id IN (
       SELECT user_id
       FROM group_members
       WHERE group_id = $1
     )
       OR id = $2::uuid
     ORDER BY id
     ${lock ? "FOR UPDATE" : ""}`,
    [groupId, additionalUserId]
  );

  return result.rows;
}

function getHost(
  group: GroupRow,
  members: UserProfile[]
): UserProfile {
  const host = members.find(
    member => member.id === group.host_user_id
  );

  if (!host) {
    throw new ApiError(
      409,
      "GROUP_HOST_MISSING",
      "The group host is unavailable."
    );
  }

  return host;
}

function groupConstraints(
  group: GroupRow,
  members: UserProfile[]
) {
  return mergeConstraints(
    { max_total: group.max_total },
    ...members.map(member => ({
      diet: member.diet,
      exclude_allergens: member.allergens,
    }))
  );
}

function assertMembersInCity(
  group: GroupRow,
  members: UserProfile[]
) {
  if (members.some(member => member.city !== group.city)) {
    throw new ApiError(
      409,
      "GROUP_CITY_MISMATCH",
      "All group members must use the group's delivery city."
    );
  }
}

async function loadItems(
  client: Client,
  groupId: string
): Promise<GroupItemRow[]> {
  const result = await client.query<GroupItemRow>(
    `${DISH_SELECT.replace(
      "SELECT",
      "SELECT gi.user_id AS contributor_id, gi.quantity,"
    )}
     JOIN group_items gi ON gi.dish_id = d.id
     WHERE gi.group_id = $1
     ORDER BY gi.user_id, d.id
     FOR SHARE OF d, r`,
    [groupId]
  );

  return result.rows;
}

function validateBasket(
  group: GroupRow,
  members: UserProfile[],
  items: GroupItemRow[]
) {
  assertMembersInCity(group, members);

  const host = getHost(group, members);
  const constraints = groupConstraints(group, members);

  const quantities = new Map<string, number>();

  let total = 0;

  for (const dish of items) {
    const issue = policyIssues(
      dish,
      host,
      constraints
    )[0];

    if (issue) {
      throw new ApiError(
        409,
        issue.code,
        `Group basket: ${issue.message}`
      );
    }

    total += dish.price * dish.quantity;

    const quantity =
      (quantities.get(dish.id) ?? 0) + dish.quantity;

    if (quantity > 100) {
      throw new ApiError(
        409,
        "GROUP_QUANTITY_LIMIT",
        "The combined quantity of one dish cannot exceed 100."
      );
    }

    quantities.set(dish.id, quantity);
  }

  if (quantities.size > 50) {
    throw new ApiError(
      409,
      "GROUP_TOO_LARGE",
      "A group basket supports at most 50 distinct dishes."
    );
  }

  if (total > group.max_total) {
    throw new ApiError(
      409,
      "GROUP_BUDGET_EXCEEDED",
      "The combined basket exceeds the group budget."
    );
  }

  return { total, quantities, constraints };
}

function makeGroupView(
  group: GroupRow,
  members: UserProfile[],
  rows: GroupItemRow[],
  userId: string
) {
  const host = getHost(group, members);
  const constraints = groupConstraints(group, members);

  const names = new Map(
    members.map(member => [
      member.id,
      member.display_name,
    ])
  );

  const items = rows.map(dish => ({
    ...publicDish(dish, host),

    contributor_id: dish.contributor_id,
    contributor_name:
      names.get(dish.contributor_id) ?? "Member",

    is_mine: dish.contributor_id === userId,
    restaurant_name: dish.restaurant_name,
    quantity: dish.quantity,
    line_total: dish.quantity * dish.price,

    violations: policyIssues(
      dish,
      host,
      constraints
    ),
  }));

  const total = items.reduce(
    (sum, item) => sum + item.line_total,
    0
  );

  const violations = items.flatMap(
    item => item.violations
  );

  if (members.some(member => member.city !== group.city)) {
    violations.push({
      code: "GROUP_CITY_MISMATCH",
      message:
        "A member changed delivery city. Resolve this before checkout.",
    });
  }

  if (total > group.max_total) {
    violations.push({
      code: "GROUP_BUDGET_EXCEEDED",
      message: "Group basket exceeds its budget.",
    });
  }

  return {
    ...summary(group, userId),

    members: members.map(member => ({
      id: member.id,
      name: member.display_name,
      is_host: member.id === group.host_user_id,
      is_you: member.id === userId,
    })),

    constraints,
    items,
    total,
    remaining_budget: Math.max(0, group.max_total - total),

    delivery_eta_minutes: Math.max(
      0,
      ...items.map(item => item.delivery_eta_minutes)
    ),

    violations,
  };
}

export type GroupView = ReturnType<typeof makeGroupView>;

export async function listGroups(userId: string) {
  return withDb(async client => {
    const result = await client.query<GroupRow>(
      `SELECT ${GROUP_COLUMNS}
       FROM group_orders g
       JOIN group_members m ON m.group_id = g.id
       WHERE m.user_id = $1
       ORDER BY g.created_at DESC
       LIMIT 40`,
      [userId]
    );

    return {
      groups: result.rows.map(
        group => summary(group, userId)
      ),
    };
  });
}

export async function getGroup(
  userId: string,
  groupId: string
) {
  return withTransaction(async client => {
    const group = await lockMemberGroup(
      client, groupId, userId
    );

    const members = await loadMembers(
      client, group.id, false
    );

    const items = await loadItems(
      client, group.id
    );

    return makeGroupView(
      group, members, items, userId
    );
  });
}

export async function createGroup(
  userId: string,
  title: string,
  maxTotal: number
) {
  return withTransaction(async client => {
    const result = await client.query<UserProfile>(
      `SELECT ${PROFILE_COLUMNS}
       FROM users
       WHERE id = $1 FOR UPDATE`,
      [userId]
    );

    const user = result.rows[0];

    if (!user) {
      throw new ApiError(
        404, "USER_NOT_FOUND", "User not found."
      );
    }

    const active = await client.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count
       FROM group_orders
       WHERE host_user_id = $1
         AND status = 'OPEN'
         AND expires_at > NOW()`,
      [userId]
    );

    if (active.rows[0].count >= 5) {
      throw new ApiError(
        409,
        "GROUP_LIMIT",
        "Close an existing group before creating another."
      );
    }

    const code = inviteCode();

    const created = await client.query<GroupRow>(
      `INSERT INTO group_orders (
         host_user_id, title, city,
         max_total, invite_hash
       )
       VALUES ($1,$2,$3,$4,$5)
       RETURNING
         id, host_user_id, title, city,
         max_total, status, expires_at,
         created_at, transferred_at`,
      [
        user.id,
        title,
        user.city,
        maxTotal,
        hashToken(code),
      ]
    );

    const group = created.rows[0];

    await client.query(
      `INSERT INTO group_members(group_id, user_id)
       VALUES ($1, $2)`,
      [group.id, user.id]
    );

    return {
      group: makeGroupView(
        group, [user], [], userId
      ),
      invite_code: code,
    };
  });
}

export async function joinGroup(
  userId: string,
  code: string
) {
  return withTransaction(async client => {
    const result = await client.query<GroupRow>(
      `SELECT ${GROUP_COLUMNS}
       FROM group_orders g
       WHERE g.invite_hash = $1
       FOR UPDATE OF g`,
      [hashToken(code)]
    );

    const group = result.rows[0];

    if (!group) {
      throw new ApiError(
        404,
        "INVALID_INVITATION",
        "This invitation is invalid or has been replaced."
      );
    }

    assertOpen(group);

    const existing = await client.query(
      `SELECT user_id
       FROM group_members
       WHERE group_id = $1 AND user_id = $2`,
      [group.id, userId]
    );

    const members = await loadMembers(
      client, group.id, true, userId
    );

    const items = await loadItems(
      client, group.id
    );

    if (existing.rowCount) {
      return makeGroupView(
        group, members, items, userId
      );
    }

    if (members.length > 12) {
      throw new ApiError(
        409,
        "GROUP_FULL",
        "A group can contain at most 12 members."
      );
    }

    // Joining may introduce stricter group requirements.
    // Reject the join if existing dishes conflict with them.
    validateBasket(group, members, items);

    await client.query(
      `INSERT INTO group_members(group_id, user_id)
       VALUES ($1, $2)`,
      [group.id, userId]
    );

    return makeGroupView(
      group, members, items, userId
    );
  });
}

export async function searchGroup(
  userId: string,
  groupId: string,
  query: string
) {
  return withTransaction(async client => {
    const group = await lockMemberGroup(
      client, groupId, userId
    );

    assertOpen(group);

    const members = await loadMembers(
      client, group.id, false
    );

    assertMembersInCity(group, members);

    const host = getHost(group, members);

    const constraints = groupConstraints(
      group, members
    );

    const items = await loadItems(
      client, group.id
    );

    const total = items.reduce(
      (sum, item) =>
        sum + item.price * item.quantity,
      0
    );

    const remaining = Math.max(
      0,
      group.max_total - total
    );

    const result = await client.query<CatalogueDish>(
      `${DISH_SELECT}
       WHERE r.city = $1
         AND r.is_open = TRUE
         AND (
           $2 = ''
           OR d.name ILIKE '%' || $2 || '%'
           OR r.name ILIKE '%' || $2 || '%'
           OR r.cuisine ILIKE '%' || $2 || '%'
         )
       ORDER BY d.rating DESC, d.price ASC, d.id`,
      [group.city, query]
    );

    return {
      dishes: result.rows
        .filter(dish =>
          dish.price <= remaining &&
          policyIssues(
            dish, host, constraints
          ).length === 0
        )
        .slice(0, 30)
        .map(dish => ({
          ...publicDish(dish, host),
          restaurant_name: dish.restaurant_name,
        })),

      remaining_budget: remaining,
      constraints,
    };
  });
}

export async function setGroupItem(
  userId: string,
  groupId: string,
  dishId: string,
  quantity: number
) {
  return withTransaction(async client => {
    const group = await lockMemberGroup(
      client, groupId, userId
    );

    assertOpen(group);

    const members = await loadMembers(
      client, group.id, true
    );

    if (quantity === 0) {
      await client.query(
        `DELETE FROM group_items
         WHERE group_id = $1
           AND user_id = $2
           AND dish_id = $3`,
        [group.id, userId, dishId]
      );
    } else {
      assertMembersInCity(group, members);

      const dish = await findDish(
        client, dishId
      );

      const issue = policyIssues(
        dish,
        getHost(group, members),
        groupConstraints(group, members)
      )[0];

      if (issue) {
        throw new ApiError(
          409,
          issue.code,
          `Group basket: ${issue.message}`
        );
      }

      await client.query(
        `INSERT INTO group_items (
           group_id, user_id, dish_id, quantity
         )
         VALUES ($1,$2,$3,$4)
         ON CONFLICT(group_id, user_id, dish_id)
         DO UPDATE SET
           quantity = EXCLUDED.quantity,
           updated_at = NOW()`,
        [
          group.id,
          userId,
          dishId,
          quantity,
        ]
      );
    }

    const items = await loadItems(
      client, group.id
    );

    // Removing an item remains possible when restrictions
    // have changed and the basket needs correction.
    if (quantity > 0) {
      validateBasket(group, members, items);
    }

    return makeGroupView(
      group, members, items, userId
    );
  });
}

export async function rotateGroupInvitation(
  userId: string,
  groupId: string
) {
  return withTransaction(async client => {
    const group = await lockMemberGroup(
      client, groupId, userId
    );

    assertHost(group, userId);
    assertOpen(group);

    const code = inviteCode();

    await client.query(
      `UPDATE group_orders
       SET invite_hash = $2
       WHERE id = $1`,
      [group.id, hashToken(code)]
    );

    return {
      invite_code: code,
    };
  });
}

export async function cancelGroup(
  userId: string,
  groupId: string
) {
  return withTransaction(async client => {
    const group = await lockMemberGroup(
      client, groupId, userId
    );

    assertHost(group, userId);
    assertOpen(group);

    await client.query(
      `UPDATE group_orders
       SET status = 'CANCELLED'
       WHERE id = $1`,
      [group.id]
    );

    group.status = "CANCELLED";

    const members = await loadMembers(
      client, group.id, false
    );

    const items = await loadItems(
      client, group.id
    );

    return makeGroupView(
      group, members, items, userId
    );
  });
}

export async function leaveGroup(
  userId: string,
  groupId: string
) {
  return withTransaction(async client => {
    const group = await lockMemberGroup(
      client, groupId, userId
    );

    assertOpen(group);

    if (group.host_user_id === userId) {
      throw new ApiError(
        409,
        "HOST_CANNOT_LEAVE",
        "The host must cancel the group instead."
      );
    }

    // The composite foreign key also removes this
    // member's contributions.
    await client.query(
      `DELETE FROM group_members
       WHERE group_id = $1 AND user_id = $2`,
      [group.id, userId]
    );

    return { left: true };
  });
}

export async function transferGroupToCart(
  userId: string,
  groupId: string
) {
  return withTransaction(async client => {
    const group = await lockMemberGroup(
      client, groupId, userId
    );

    assertHost(group, userId);
    assertOpen(group);

    const members = await loadMembers(
      client, group.id, true
    );

    const items = await loadItems(
      client, group.id
    );

    if (!items.length) {
      throw new ApiError(
        409,
        "EMPTY_GROUP_BASKET",
        "Add dishes before preparing group checkout."
      );
    }

    // Revalidate every item against the current profiles,
    // including any changed diet or allergen restrictions.
    const verified = validateBasket(
      group, members, items
    );

    const { user, cart } = await lockCart(
      client, userId
    );

    const current = await getCartSnapshot(
      client, user, cart
    );

    if (current.items.length) {
      throw new ApiError(
        409,
        "PERSONAL_CART_NOT_EMPTY",
        "Your personal cart must be empty before transferring a group basket."
      );
    }

    // Merge duplicate dish IDs contributed by different
    // members into the ordinary commerce cart.
    const aggregated = [
      ...verified.quantities.entries(),
    ].map(([dishId, quantity]) => ({
      dish_id: dishId,
      quantity,
    }));

    await client.query(
      `INSERT INTO cart_items (
         cart_id, dish_id, quantity
       )
       SELECT $1::uuid, dish_id, quantity
       FROM jsonb_to_recordset($2::jsonb)
       AS item(dish_id TEXT, quantity INTEGER)`,
      [
        cart.id,
        JSON.stringify(aggregated),
      ]
    );

    // Preserve the shared group safety and budget
    // requirements in the host's checkout cart.
    const constraints = mergeConstraints(
      cart.constraints,
      verified.constraints
    );

    const updated = await client.query<CartRow>(
      `UPDATE carts SET
         version = version + 1,
         constraints = $2::jsonb,
         updated_at = NOW()
       WHERE id = $1
       RETURNING id, user_id, version, constraints`,
      [
        cart.id,
        JSON.stringify(constraints),
      ]
    );

    const snapshot = await getCartSnapshot(
      client,
      user,
      updated.rows[0]
    );

    assertCheckoutAllowed(snapshot);

    // Prevent an old conversation approval from being
    // reused after transferring a different basket.
    await client.query(
      `UPDATE genie_conversations
       SET pending = NULL,
           updated_at = NOW()
       WHERE user_id = $1`,
      [userId]
    );

    const closed = await client.query<{
      transferred_at: Date;
    }>(
      `UPDATE group_orders
       SET status = 'TRANSFERRED',
           transferred_at = NOW()
       WHERE id = $1
       RETURNING transferred_at`,
      [group.id]
    );

    group.status = "TRANSFERRED";
    group.transferred_at =
      closed.rows[0].transferred_at;

    return {
      group: makeGroupView(
        group, members, items, userId
      ),
      cart: snapshot,
    };
  });
}
