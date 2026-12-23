export interface CatalogueDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  restaurant_name: string;
  city: string;
  cuisine: string;
  restaurant_lat: number;
  restaurant_lng: number;
  restaurant_rating: number;
  restaurant_is_open: boolean;
  restaurant_price_band: number;
  open_hours: string;
}

export interface PolicyIssue {
  code: string;
  message: string;
}
