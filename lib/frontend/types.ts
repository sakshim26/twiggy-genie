export type Diet = "veg" | "jain" | "eggetarian" | "nonveg";

export const CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
] as const;

export const DIETS: { value: Diet; label: string }[] = [
  { value: "veg", label: "Vegetarian" },
  { value: "nonveg", label: "Non-vegetarian" },
  { value: "jain", label: "Jain" },
  { value: "eggetarian", label: "Eggetarian" },
];

export const ALLERGENS = [
  { value: "peanut", label: "Peanuts" },
  { value: "tree_nut", label: "Tree nuts" },
  { value: "dairy", label: "Dairy" },
  { value: "gluten", label: "Gluten" },
  { value: "soy", label: "Soy" },
  { value: "egg", label: "Eggs" },
  { value: "shellfish", label: "Shellfish" },
];

export interface ProfileFields {
  display_name: string;
  diet: Diet;
  allergens: string[];
  city: string;
  address: string;
  budget: number;
}

export interface User extends ProfileFields {
  id: string;
  email: string;
  is_eval: boolean;
  profile_version: number;
}

export interface CartItem {
  id: string;
  restaurant_id: string;
  restaurant_name: string;
  name: string;
  quantity: number;
  price: number;
  line_total: number;
  veg_type: string;
  allergens: string[];
  jain_friendly: boolean;
  delivery_eta_minutes: number;
  violations: string[];
}

export interface Cart {
  cart_id: string;
  version: number;
  items: CartItem[];
  total: number;
  delivery_eta_minutes: number;
  constraints?: {
    max_total?: number;
    max_eta_minutes?: number;
  };
  default_budget: number;
  over_default_budget: boolean;
  requires_high_value_confirmation: boolean;
  violations: string[];
}

export interface PendingPreview {
  total: number;
  stage: "approval" | "additional_approval";
  expires_at?: string;
  requires_budget_confirmation: boolean;
  requires_high_value_confirmation: boolean;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface Conversation {
  messages: ChatMessage[];
  pending: PendingPreview | null;
  last_order_id: string | null;
}

export function money(value: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value);
}

export function dietLabel(diet: Diet) {
  return DIETS.find(item => item.value === diet)?.label ?? diet;
}

