import { z } from "zod";

export const CITY_LOCATIONS = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.0760, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.2090 },
  Hyderabad: { lat: 17.3850, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
} as const;

export type City = keyof typeof CITY_LOCATIONS;

export const dietSchema = z.enum([
  "veg", "jain", "eggetarian", "nonveg"
]);

const citySchema = z.string().trim().transform(value => {
  const lower = value.toLowerCase();

  if (lower === "bangalore") return "Bengaluru";
  if (lower === "new delhi") return "Delhi";

  return Object.keys(CITY_LOCATIONS).find(
    city => city.toLowerCase() === lower
  ) ?? value;
}).pipe(z.enum([
  "Bengaluru", "Mumbai", "Delhi",
  "Hyderabad", "Chennai", "Pune"
]));

const aliases: Record<string, string> = {
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  milk: "dairy",
  lactose: "dairy",
  eggs: "egg",
  wheat: "gluten",
  soybean: "soy",
  soya: "soy",
  tree_nuts: "tree_nut",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
};

export function normalizeAllergens(values: string[]): string[] {
  const result = new Set<string>();

  for (const value of values) {
    const key = value.trim().toLowerCase().replace(/[\s-]+/g, "_");

    if (!key) continue;

    if (key === "nuts" || key === "nut") {
      result.add("peanut");
      result.add("tree_nut");
    } else {
      result.add(Object.prototype.hasOwnProperty.call(aliases, key) ? aliases[key] : key);
    }
  }

  return [...result].sort();
}

const allergensSchema = z.array(
  z.string().trim().min(1).max(60)
).max(20).transform(normalizeAllergens);

const profileFields = {
  diet: dietSchema,
  allergens: allergensSchema,
  city: citySchema,
  budget: z.number().int().min(1).max(100000),
};

const coordinateFields = {
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
};

const passwordSchema = z.string().min(10).max(128);

export const evalProfileSchema = z.object({
  ...profileFields,
  allergens: allergensSchema.default([]),
  budget: profileFields.budget.default(500),
});

export const signupSchema = z.object({
  ...profileFields,
  ...coordinateFields,
  allergens: allergensSchema.default([]),
  budget: profileFields.budget.default(500),
  email: z.string().trim().email().max(254)
    .transform(v => v.toLowerCase()),
  display_name: z.string().trim().min(1).max(100),
  password: passwordSchema,
  address: z.string().trim().min(3).max(500),
}).refine(
  v => (v.lat === undefined) === (v.lng === undefined),
  "Latitude and longitude must be provided together"
);

export const loginSchema = z.object({
  email: z.string().trim().email().max(254)
    .transform(v => v.toLowerCase()),
  password: z.string().min(1).max(128),
});

export const profilePatchSchema = z.object({
  ...profileFields,
  ...coordinateFields,
  address: z.string().trim().min(3).max(500),
  display_name: z.string().trim().min(1).max(100),
}).partial().refine(
  v => (v.lat === undefined) === (v.lng === undefined),
  "Latitude and longitude must be provided together"
);

export type SignupInput = z.infer<typeof signupSchema>;
export type EvalProfile = z.infer<typeof evalProfileSchema>;
export type ProfilePatch = z.infer<typeof profilePatchSchema>;

