import type { Client } from "pg";
import type { UserProfile } from "@/lib/auth/session";
import { withDb } from "@/lib/db";
import { ApiError } from "@/lib/utils/http";
import type { SearchFilters, MenuInput } from "@/lib/schemas/commerce";
import type { CatalogueDish } from "@/lib/commerce/types";
import { calculateEta } from "@/lib/commerce/eta";
import {
  effectiveAllergens,
  effectiveVegType,
  policyIssues,
  unknownAllergens,
} from "@/lib/guardrails/policy";

export const DISH_SELECT = `
  SELECT
    d.id, d.restaurant_id, d.name, d.veg_type,
    d.jain_friendly, d.spice_level, d.allergens,
    d.price, d.prep_minutes, d.rating,
    r.name AS restaurant_name,
    r.city, r.cuisine,
    r.lat AS restaurant_lat,
    r.lng AS restaurant_lng,
    r.rating AS restaurant_rating,
    r.is_open AS restaurant_is_open,
    r.price_band AS restaurant_price_band,
    r.open_hours
  FROM dishes d
  JOIN restaurants r ON r.id = d.restaurant_id
`;

export async function findDish(client: Client, dishId: string) {
  const result = await client.query<CatalogueDish>(
    `${DISH_SELECT} WHERE d.id = $1`,
    [dishId]
  );

  if (!result.rows[0]) {
    throw new ApiError(404, "DISH_NOT_FOUND", "Dish not found");
  }

  return result.rows[0];
}

function normalize(value: string) {
  return value.toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function matchesQuery(dish: CatalogueDish, query?: string) {
  if (!query) return true;

  const searchable = normalize(
    `${dish.name} ${dish.restaurant_name} ${dish.cuisine}`
  );

  const normalized = normalize(query);

  return normalized.split(" ").filter(Boolean).every(
    term => searchable.includes(term)
  );
}

function validateCity(user: UserProfile, city?: string) {
  if (!city) return;

  const requested = city.toLowerCase() === "bangalore"
    ? "bengaluru"
    : city.toLowerCase() === "new delhi"
      ? "delhi"
      : city.toLowerCase();

  if (requested !== user.city.toLowerCase()) {
    throw new ApiError(
      400, "CITY_MISMATCH",
      "Search must use your current delivery city"
    );
  }
}

function matchesFilters(
  dish: CatalogueDish,
  user: UserProfile,
  filters: SearchFilters,
  allowClosed = false
) {
  const issues = policyIssues(dish, user, filters);

  if (issues.some(issue =>
    !allowClosed || issue.code !== "RESTAURANT_CLOSED"
  )) return false;

  if (!matchesQuery(dish, filters.query)) return false;

  if (
    filters.restaurant_id &&
    filters.restaurant_id !== dish.restaurant_id
  ) return false;

  if (
    filters.cuisine &&
    !normalize(dish.cuisine).includes(normalize(filters.cuisine))
  ) return false;

  const type = effectiveVegType(dish);

  if (filters.veg_type && filters.veg_type !== type) return false;
  if (filters.veg === true && type !== "veg") return false;
  if (filters.veg === false && type === "veg") return false;
  if (filters.jain_friendly === true && !dish.jain_friendly) return false;

  if (
    filters.max_price !== undefined &&
    dish.price > filters.max_price
  ) return false;

  if (
    filters.max_total !== undefined &&
    dish.price * (filters.quantity ?? 1) > filters.max_total
  ) return false;

  if (
    filters.min_rating !== undefined &&
    dish.restaurant_rating < filters.min_rating
  ) return false;

  if (
    filters.min_dish_rating !== undefined &&
    dish.rating < filters.min_dish_rating
  ) return false;

  if (
    filters.min_spice !== undefined &&
    dish.spice_level < filters.min_spice
  ) return false;

  if (
    filters.max_spice !== undefined &&
    dish.spice_level > filters.max_spice
  ) return false;

  if (
    filters.spice_level !== undefined &&
    dish.spice_level !== filters.spice_level
  ) return false;

  return true;
}

export function publicDish(dish: CatalogueDish, user: UserProfile) {
  return {
    id: dish.id,
    restaurant_id: dish.restaurant_id,
    name: dish.name,
    veg_type: effectiveVegType(dish),
    jain_friendly: dish.jain_friendly &&
      effectiveVegType(dish) === "veg",
    spice_level: dish.spice_level,
    allergens: effectiveAllergens(dish),
    price: dish.price,
    rating: dish.rating,
    orderable: dish.restaurant_is_open,
    ...calculateEta(dish, user),
  };
}

function publicRestaurant(dish: CatalogueDish) {
  return {
    id: dish.restaurant_id,
    name: dish.restaurant_name,
    city: dish.city,
    cuisine: dish.cuisine,
    rating: dish.restaurant_rating,
    open_hours: dish.open_hours,
    is_open: dish.restaurant_is_open,
    price_band: dish.restaurant_price_band,
  };
}

function compareDishes(
  a: CatalogueDish,
  b: CatalogueDish,
  user: UserProfile,
  filters: SearchFilters
) {
  const etaA = calculateEta(a, user).delivery_eta_minutes;
  const etaB = calculateEta(b, user).delivery_eta_minutes;

  if (filters.sort_by === "price") {
    return a.price - b.price || b.rating - a.rating;
  }

  if (filters.sort_by === "eta") {
    return etaA - etaB || b.rating - a.rating;
  }

  if (filters.sort_by === "rating") {
    return b.rating - a.rating || etaA - etaB;
  }

  const quantity = filters.quantity ?? 1;
  const withinA = a.price * quantity <= user.budget ? 1 : 0;
  const withinB = b.price * quantity <= user.budget ? 1 : 0;

  return withinB - withinA ||
    b.rating - a.rating ||
    etaA - etaB ||
    a.price - b.price;
}

export async function searchRestaurants(
  user: UserProfile,
  filters: SearchFilters
) {
  validateCity(user, filters.city);

  return withDb(async client => {
    const result = await client.query<CatalogueDish>(
      `${DISH_SELECT} WHERE r.city = $1 AND r.is_open = TRUE`,
      [user.city]
    );

    const matched = result.rows
      .filter(dish => matchesFilters(dish, user, filters))
      .sort((a, b) => compareDishes(a, b, user, filters));

    const groups = new Map<string, CatalogueDish[]>();

    for (const dish of matched) {
      const group = groups.get(dish.restaurant_id) ?? [];
      group.push(dish);
      groups.set(dish.restaurant_id, group);
    }

    const restaurants = [...groups.values()]
      .slice(0, filters.limit ?? 10)
      .map(dishes => ({
        ...publicRestaurant(dishes[0]),
        matching_dish_count: dishes.length,
        dishes: dishes
          .slice(0, filters.dishes_per_restaurant ?? 4)
          .map(dish => publicDish(dish, user)),
      }));

    return {
      restaurants,
      total_restaurants: groups.size,
      total_matching_dishes: matched.length,
      unverified_allergens: unknownAllergens(user, filters),
    };
  });
}

export async function getMenu(user: UserProfile, input: MenuInput) {
  validateCity(user, input.city);

  return withDb(async client => {
    const result = await client.query<CatalogueDish>(
      `${DISH_SELECT} WHERE r.id = $1`,
      [input.restaurant_id]
    );

    if (!result.rows.length) {
      throw new ApiError(
        404, "RESTAURANT_NOT_FOUND",
        "Restaurant not found"
      );
    }

    const first = result.rows[0];

    if (first.city !== user.city) {
      throw new ApiError(
        400, "CITY_MISMATCH",
        "Restaurant is outside your delivery city"
      );
    }

    const dishes = result.rows
      .filter(dish => matchesFilters(dish, user, input, true))
      .sort((a, b) => compareDishes(a, b, user, input))
      .slice(0, input.limit ?? 25)
      .map(dish => publicDish(dish, user));

    return {
      restaurant: publicRestaurant(first),
      dishes,
      total_menu_items: result.rows.length,
      matching_dishes: dishes.length,
      unverified_allergens: unknownAllergens(user, input),
    };
  });
}
