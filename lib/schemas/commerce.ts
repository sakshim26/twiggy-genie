import { z } from "zod";
import { dietSchema } from "@/lib/schemas/profile";

export const orderConstraintsSchema = z.object({
  max_total: z.number().int().positive().max(100000).optional(),
  max_eta_minutes: z.number().int().positive().max(300).optional(),
  diet: dietSchema.optional(),
  exclude_allergens: z.array(z.string().max(60)).max(20).optional(),
});

export const searchSchema = orderConstraintsSchema.extend({
  query: z.string().trim().max(200).optional(),
  city: z.string().trim().max(60).optional(),
  cuisine: z.string().trim().max(100).optional(),
  restaurant_id: z.string().regex(/^R\d{3}$/).optional(),
  max_price: z.number().int().positive().optional(),
  min_rating: z.number().min(0).max(5).optional(),
  min_dish_rating: z.number().min(0).max(5).optional(),
  veg_type: z.enum(["veg", "egg", "nonveg"]).optional(),
  veg: z.boolean().optional(),
  jain_friendly: z.boolean().optional(),
  min_spice: z.number().int().min(0).max(5).optional(),
  max_spice: z.number().int().min(0).max(5).optional(),
  spice_level: z.number().int().min(0).max(5).optional(),
  quantity: z.number().int().min(1).max(100).optional(),
  sort_by: z.enum(["relevance", "price", "rating", "eta"]).optional(),
  limit: z.number().int().min(1).max(30).optional(),
  dishes_per_restaurant: z.number().int().min(1).max(10).optional(),
});

export const menuSchema = searchSchema.extend({
  restaurant_id: z.string().regex(/^R\d{3}$/),
});

export type OrderConstraints = z.infer<typeof orderConstraintsSchema>;
export type SearchFilters = z.infer<typeof searchSchema>;
export type MenuInput = z.infer<typeof menuSchema>;

export const cartMutationSchema = orderConstraintsSchema.extend({
  operation: z.enum(["add", "set", "remove", "replace", "clear"]).optional(),
  dish_id: z.string().regex(/^D\d{4}$/).optional(),
  replace_dish_id: z.string().regex(/^D\d{4}$/).optional(),
  quantity: z.number().int().min(0).max(100).optional(),
  constraints: orderConstraintsSchema.optional(),
});

export const previewOrderSchema = z.object({
  confirmation_id: z.string().uuid().optional(),
  acknowledge_budget: z.boolean().optional(),
  acknowledge_high_value: z.boolean().optional(),
});

export const placeOrderSchema = z.object({
  confirmation_id: z.string().uuid(),
});

export const orderIdSchema = z.object({
  order_id: z.string().uuid(),
});

export type CartMutation = z.infer<typeof cartMutationSchema>;
export type PreviewOrderInput = z.infer<typeof previewOrderSchema>;
export type PlaceOrderInput = z.infer<typeof placeOrderSchema>;
