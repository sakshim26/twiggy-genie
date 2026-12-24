import { z } from "zod";

const groupId = z.string().uuid();

export const groupActionSchema = z.discriminatedUnion(
  "action",
  [
    z.object({
      action: z.literal("create"),
      title: z.string().trim().min(1).max(80),
      max_total: z.number().int().min(1).max(100000),
    }),

    z.object({
      action: z.literal("join"),
      invite_code: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    }),

    z.object({
      action: z.literal("search"),
      group_id: groupId,
      query: z.string().trim().max(120).default(""),
    }),

    z.object({
      action: z.literal("set_item"),
      group_id: groupId,
      dish_id: z.string().regex(/^D\d{4}$/),
      quantity: z.number().int().min(0).max(100),
    }),

    z.object({
      action: z.literal("transfer"),
      group_id: groupId,
    }),

    z.object({
      action: z.literal("invite"),
      group_id: groupId,
    }),

    z.object({
      action: z.literal("cancel"),
      group_id: groupId,
    }),

    z.object({
      action: z.literal("leave"),
      group_id: groupId,
    }),
  ]
);

export const groupIdSchema = groupId;

export type GroupAction = z.infer<typeof groupActionSchema>;
