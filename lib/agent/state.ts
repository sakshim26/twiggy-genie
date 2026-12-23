import { randomUUID } from "node:crypto";
import { z } from "zod";

import { withDb, withTransaction } from "@/lib/db";
import { ApiError } from "@/lib/utils/http";

const MAX_HISTORY = 20;
const MAX_CONTENT_LENGTH = 6000;
const LEASE_SECONDS = 150;

export const messageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().max(MAX_CONTENT_LENGTH),
});

export const pendingSchema = z.object({
  confirmation_id: z.string().uuid(),
  stage: z.enum(["approval", "additional_approval"]),
  cart_version: z.number().int(),
  total: z.number().nonnegative(),
  expires_at: z.string(),
  requires_budget_confirmation: z.boolean(),
  requires_high_value_confirmation: z.boolean(),
});

export type ChatMessage = z.infer<typeof messageSchema>;
export type PendingApproval = z.infer<typeof pendingSchema>;

export interface ConversationState {
  history: ChatMessage[];
  pending: PendingApproval | null;
  lastOrderId: string | null;
}

export interface ClaimedTurn extends ConversationState {
  runId: string;
}

interface StateRow {
  history: unknown;
  pending: unknown;
  last_order_id: string | null;
  busy?: boolean;
}

function parseState(row?: StateRow): ConversationState {
  return {
    history: z.array(messageSchema).parse(
      row?.history ?? []
    ),
    pending: row?.pending
      ? pendingSchema.parse(row.pending)
      : null,
    lastOrderId: row?.last_order_id ?? null,
  };
}

export async function getConversation(
  userId: string
): Promise<ConversationState> {
  return withDb(async (client) => {
    const result = await client.query<StateRow>(
      `SELECT history, pending, last_order_id
       FROM genie_conversations
       WHERE user_id = $1`,
      [userId]
    );

    return parseState(result.rows[0]);
  });
}

export async function beginTurn(
  userId: string
): Promise<ClaimedTurn> {
  return withTransaction(async (client) => {
    await client.query(
      `INSERT INTO genie_conversations (user_id)
       VALUES ($1)
       ON CONFLICT (user_id) DO NOTHING`,
      [userId]
    );

    const result = await client.query<StateRow>(
      `SELECT
         history,
         pending,
         last_order_id,
         (
           run_id IS NOT NULL
           AND lease_until > NOW()
         ) AS busy
       FROM genie_conversations
       WHERE user_id = $1
       FOR UPDATE`,
      [userId]
    );

    const row = result.rows[0];

    if (row.busy) {
      throw new ApiError(
        409,
        "AGENT_BUSY",
        "Genie is already processing another request."
      );
    }

    const state = parseState(row);
    const runId = randomUUID();

    await client.query(
      `UPDATE genie_conversations
       SET
         run_id = $2,
         lease_until = NOW() +
           ($3 * INTERVAL '1 second'),
         pending = NULL,
         updated_at = NOW()
       WHERE user_id = $1`,
      [userId, runId, LEASE_SECONDS]
    );

    return {
      ...state,
      runId,
    };
  });
}

export async function finishTurn(
  userId: string,
  runId: string,
  state: ConversationState
): Promise<void> {
  const history = state.history
    .slice(-MAX_HISTORY)
    .map((message) => ({
      role: message.role,
      content: message.content.slice(
        0,
        MAX_CONTENT_LENGTH
      ),
    }));

  const pending = state.pending
    ? pendingSchema.parse(state.pending)
    : null;

  await withDb(async (client) => {
    const result = await client.query(
      `UPDATE genie_conversations
       SET
         history = $3::jsonb,
         pending = $4::jsonb,
         last_order_id = $5,
         run_id = NULL,
         lease_until = NULL,
         updated_at = NOW()
       WHERE user_id = $1
         AND run_id = $2`,
      [
        userId,
        runId,
        JSON.stringify(history),
        pending ? JSON.stringify(pending) : null,
        state.lastOrderId,
      ]
    );

    if (result.rowCount !== 1) {
      throw new ApiError(
        409,
        "AGENT_LEASE_LOST",
        "This conversation request is no longer active."
      );
    }
  });
}

export async function releaseTurn(
  userId: string,
  runId: string
): Promise<void> {
  await withDb(async (client) => {
    await client.query(
      `UPDATE genie_conversations
       SET
         run_id = NULL,
         lease_until = NULL,
         updated_at = NOW()
       WHERE user_id = $1
         AND run_id = $2`,
      [userId, runId]
    );
  });
}
