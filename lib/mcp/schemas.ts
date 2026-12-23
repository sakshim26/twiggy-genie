import { z } from "zod";

export const dishOutputSchema = z.looseObject({
  id: z.string(),
  restaurant_id: z.string(),
  name: z.string(),
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  spice_level: z.number(),
  allergens: z.array(z.string()),
  price: z.number(),
  rating: z.number(),
  orderable: z.boolean(),
  distance_km: z.number(),
  travel_minutes: z.number(),
  prep_minutes: z.number(),
  delivery_eta_minutes: z.number(),
});

const restaurantSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  cuisine: z.string(),
  rating: z.number(),
  is_open: z.boolean(),
});

const violationSchema = z.looseObject({
  code: z.string(),
  message: z.string(),
});

export const searchOutputSchema = z.looseObject({
  restaurants: z.array(
    restaurantSchema.extend({
      matching_dish_count: z.number(),
      dishes: z.array(dishOutputSchema),
    })
  ),
});

export const menuOutputSchema = z.looseObject({
  restaurant: restaurantSchema,
  dishes: z.array(dishOutputSchema),
});

export const cartOutputSchema = z.looseObject({
  cart_id: z.string(),
  version: z.number(),
  profile_version: z.number(),
  items: z.array(
    dishOutputSchema.extend({
      quantity: z.number(),
      line_total: z.number(),
      restaurant_name: z.string(),
    })
  ),
  total: z.number(),
  delivery_eta_minutes: z.number(),
  constraints: z.record(z.string(), z.unknown()),
  default_budget: z.number(),
  over_default_budget: z.boolean(),
  requires_high_value_confirmation: z.boolean(),
  violations: z.array(violationSchema),
});

export const previewOutputSchema = z.looseObject({
  confirmation_id: z.string(),
  expires_at: z.string(),
  cart: cartOutputSchema,
  requires_budget_confirmation: z.boolean(),
  requires_high_value_confirmation: z.boolean(),
  requires_user_confirmation: z.boolean(),
});

const orderStatusSchema = z.enum([
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
]);

export const placeOutputSchema = z.looseObject({
  order_id: z.string(),
  status: orderStatusSchema,
  total: z.number(),
  delivery_eta_minutes: z.number(),
  placed_at: z.string(),
  items: z.array(z.record(z.string(), z.unknown())),
});

export const trackOutputSchema = z.looseObject({
  order_id: z.string(),
  status: orderStatusSchema,
  total: z.number(),
  delivery_eta_minutes: z.number(),
  events: z.array(
    z.looseObject({
      status: orderStatusSchema,
    })
  ),
});

export const cancelOutputSchema = z.looseObject({
  order_id: z.string(),
  status: orderStatusSchema,
});
