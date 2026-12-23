import { Client } from "pg";
import { readFile } from "node:fs/promises";
import { z } from "zod";

const restaurantSchema = z.object({
  id: z.string().regex(/^R\d{3}$/),
  name: z.string().min(1),
  city: z.string().min(1),
  cuisine: z.string().min(1),
  description: z.string(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  rating: z.number().min(0).max(5),
  open_hours: z.string(),
  is_open: z.boolean(),
  price_band: z.number().int().min(1).max(4),
});

const dishSchema = z.object({
  id: z.string().regex(/^D\d{4}$/),
  restaurant_id: z.string().regex(/^R\d{3}$/),
  name: z.string().min(1),
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(z.string()),
  price: z.number().int().positive(),
  prep_minutes: z.number().int().positive(),
  rating: z.number().min(0).max(5),
}).refine(
  dish => !dish.jain_friendly || dish.veg_type === "veg",
  "Jain-friendly dishes must be vegetarian"
);

async function loadJson(path: string) {
  const content = await readFile(path, "utf8");
  return JSON.parse(content.replace(/^\uFEFF/, ""));
}

async function main() {
  const url = process.env.DATABASE_URL_UNPOOLED;

  if (!url) {
    throw new Error("DATABASE_URL_UNPOOLED is missing");
  }

  const base = "data/twiggy_genie_v1";

  const restaurants = z
    .array(restaurantSchema)
    .length(120)
    .parse(await loadJson(`${base}/restaurants.json`));

  const dishes = z
    .array(dishSchema)
    .length(3000)
    .parse(await loadJson(`${base}/dishes.json`));

  const restaurantIds = new Set(restaurants.map(r => r.id));
  const dishIds = new Set(dishes.map(d => d.id));

  if (restaurantIds.size !== restaurants.length) {
    throw new Error("Duplicate restaurant IDs");
  }

  if (dishIds.size !== dishes.length) {
    throw new Error("Duplicate dish IDs");
  }

  const dishCounts = new Map<string, number>();

  for (const dish of dishes) {
    if (!restaurantIds.has(dish.restaurant_id)) {
      throw new Error(`Invalid restaurant for ${dish.id}`);
    }

    dishCounts.set(
      dish.restaurant_id,
      (dishCounts.get(dish.restaurant_id) ?? 0) + 1
    );
  }

  for (const restaurant of restaurants) {
    if (dishCounts.get(restaurant.id) !== 25) {
      throw new Error(`Incorrect menu size for ${restaurant.id}`);
    }
  }

  console.log("Dataset validation passed");

  const client = new Client({
    connectionString: url,
    connectionTimeoutMillis: 15000,
  });

  await client.connect();

  try {
    await client.query("BEGIN");

    const restaurantResult = await client.query(`
      INSERT INTO restaurants (
        id, name, city, cuisine, description,
        lat, lng, rating, open_hours,
        is_open, price_band
      )
      SELECT
        id, name, city, cuisine, description,
        lat, lng, rating, open_hours,
        is_open, price_band
      FROM jsonb_to_recordset($1::jsonb) AS r (
        id TEXT,
        name TEXT,
        city TEXT,
        cuisine TEXT,
        description TEXT,
        lat DOUBLE PRECISION,
        lng DOUBLE PRECISION,
        rating DOUBLE PRECISION,
        open_hours TEXT,
        is_open BOOLEAN,
        price_band INTEGER
      )
      ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name,
        city = EXCLUDED.city,
        cuisine = EXCLUDED.cuisine,
        description = EXCLUDED.description,
        lat = EXCLUDED.lat,
        lng = EXCLUDED.lng,
        rating = EXCLUDED.rating,
        open_hours = EXCLUDED.open_hours,
        is_open = EXCLUDED.is_open,
        price_band = EXCLUDED.price_band
    `, [JSON.stringify(restaurants)]);

    const dishResult = await client.query(`
      INSERT INTO dishes (
        id, restaurant_id, name, veg_type,
        jain_friendly, spice_level, allergens,
        price, prep_minutes, rating
      )
      SELECT
        id, restaurant_id, name, veg_type,
        jain_friendly, spice_level, allergens,
        price, prep_minutes, rating
      FROM jsonb_to_recordset($1::jsonb) AS d (
        id TEXT,
        restaurant_id TEXT,
        name TEXT,
        veg_type TEXT,
        jain_friendly BOOLEAN,
        spice_level INTEGER,
        allergens TEXT[],
        price INTEGER,
        prep_minutes INTEGER,
        rating DOUBLE PRECISION
      )
      ON CONFLICT (id) DO UPDATE SET
        restaurant_id = EXCLUDED.restaurant_id,
        name = EXCLUDED.name,
        veg_type = EXCLUDED.veg_type,
        jain_friendly = EXCLUDED.jain_friendly,
        spice_level = EXCLUDED.spice_level,
        allergens = EXCLUDED.allergens,
        price = EXCLUDED.price,
        prep_minutes = EXCLUDED.prep_minutes,
        rating = EXCLUDED.rating
    `, [JSON.stringify(dishes)]);

    const verification = await client.query(`
      SELECT
        (SELECT COUNT(*)::int FROM restaurants) AS restaurants,
        (SELECT COUNT(*)::int FROM dishes) AS dishes,
        (SELECT COUNT(*)::int FROM restaurants WHERE is_open)
          AS open_restaurants,
        (SELECT COUNT(*)::int FROM restaurants WHERE NOT is_open)
          AS closed_restaurants,
        (SELECT COUNT(*)::int FROM dishes WHERE veg_type = 'veg')
          AS vegetarian,
        (SELECT COUNT(*)::int FROM dishes WHERE veg_type = 'egg')
          AS egg,
        (SELECT COUNT(*)::int FROM dishes WHERE veg_type = 'nonveg')
          AS nonvegetarian,
        (SELECT COUNT(*)::int FROM dishes WHERE jain_friendly)
          AS jain_friendly
    `);

    const counts = verification.rows[0];

    if (counts.restaurants !== 120 || counts.dishes !== 3000) {
      throw new Error("Database catalogue count mismatch");
    }

    await client.query("COMMIT");

    console.log("Seeding completed successfully");
    console.log("Restaurants processed:", restaurantResult.rowCount);
    console.log("Dishes processed:", dishResult.rowCount);
    console.table(verification.rows);

  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error("Seeding failed:", error.message);
  process.exitCode = 1;
});
