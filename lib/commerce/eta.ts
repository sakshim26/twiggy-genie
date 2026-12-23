import type { UserProfile } from "@/lib/auth/session";
import type { CatalogueDish } from "@/lib/commerce/types";

export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRadians = (value: number) => value * Math.PI / 180;

  const deltaLat = toRadians(lat2 - lat1);
  const deltaLng = toRadians(lng2 - lng1);

  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
    Math.cos(toRadians(lat2)) *
    Math.sin(deltaLng / 2) ** 2;

  const bounded = Math.min(1, Math.max(0, a));

  return 6371 * 2 * Math.asin(Math.sqrt(bounded));
}

export function calculateEta(
  dish: CatalogueDish,
  user: Pick<UserProfile, "lat" | "lng">
) {
  const distanceKm = haversineKm(
    user.lat,
    user.lng,
    dish.restaurant_lat,
    dish.restaurant_lng
  );

  const roadDistanceKm = distanceKm * 1.25;

  const travelMinutes = Math.max(
    1,
    Math.ceil(roadDistanceKm / 25 * 60)
  );

  return {
    distance_km: Number(roadDistanceKm.toFixed(2)),
    travel_minutes: travelMinutes,
    prep_minutes: dish.prep_minutes,
    delivery_eta_minutes: dish.prep_minutes + travelMinutes,
  };
}
