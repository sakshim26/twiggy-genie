import { z } from "zod";

export type MealPeriod =
  | "breakfast"
  | "lunch"
  | "evening snacks"
  | "dinner"
  | "late night";

export interface WeatherSnapshot {
  temperature_c: number;
  weather_code: number;
  precipitation_mm: number;
  condition: string;
  source_time: string;
}

export interface DiningTheme {
  label: string;
  queries: string[];
}

export interface DiningContext {
  city: string;
  period: MealPeriod;
  weather: WeatherSnapshot | null;
  theme: DiningTheme;
  generated_at: string;
}

const CITY_COORDINATES: Record<string, [number, number]> = {
  bengaluru: [12.9716, 77.5946],
  mumbai: [19.0760, 72.8777],
  delhi: [28.6139, 77.2090],
  hyderabad: [17.3850, 78.4867],
  chennai: [13.0827, 80.2707],
  pune: [18.5204, 73.8567],
};

const weatherSchema = z.object({
  current: z.object({
    temperature_2m: z.number(),
    weather_code: z.number().int(),
    precipitation: z.number().nonnegative(),
    time: z.string(),
  }),
});

const weatherCache = new Map<
  string,
  {
    expires: number;
    data: WeatherSnapshot | null;
  }
>();

function isRainy(code: number): boolean {
  return (
    (code >= 51 && code <= 67) ||
    (code >= 80 && code <= 82) ||
    (code >= 95 && code <= 99)
  );
}

export function weatherCondition(code: number): string {
  if (code === 0) return "Clear skies";
  if (code === 1 || code === 2) return "Partly cloudy";
  if (code === 3) return "Cloudy";
  if (code === 45 || code === 48) return "Fog";
  if (code >= 95) return "Thunderstorms";
  if (isRainy(code)) return "Rain or showers";

  if (
    (code >= 71 && code <= 77) ||
    code === 85 ||
    code === 86
  ) {
    return "Snow";
  }

  return "Weather conditions available";
}

export function getMealPeriod(
  now: Date = new Date()
): MealPeriod {
  const hour = Number(
    new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .find(part => part.type === "hour")?.value
  );

  if (hour >= 5 && hour < 11) return "breakfast";
  if (hour >= 11 && hour < 16) return "lunch";
  if (hour >= 16 && hour < 19) return "evening snacks";
  if (hour >= 19 && hour < 23) return "dinner";

  return "late night";
}

export function chooseDiningTheme(
  period: MealPeriod,
  weather: Pick<
    WeatherSnapshot,
    "temperature_c" | "weather_code" | "precipitation_mm"
  > | null
): DiningTheme {
  if (
    weather &&
    (
      isRainy(weather.weather_code) ||
      weather.precipitation_mm > 0
    )
  ) {
    return {
      label: "Rainy-day comfort food",
      queries: ["khichdi", "pav bhaji", "samosa"],
    };
  }

  if (weather && weather.temperature_c >= 30) {
    return {
      label: "Something refreshing",
      queries: ["fruit custard", "lassi", "rasmalai"],
    };
  }

  if (weather && weather.temperature_c <= 18) {
    return {
      label: "Warm comfort food",
      queries: ["khichdi", "dal", "samosa"],
    };
  }

  const themes: Record<MealPeriod, DiningTheme> = {
    breakfast: {
      label: "Start your morning",
      queries: ["idli", "dosa", "poha"],
    },

    lunch: {
      label: "Lunch inspiration",
      queries: ["khichdi", "chole bhature", "biryani"],
    },

    "evening snacks": {
      label: "Evening cravings",
      queries: ["bhel puri", "pav bhaji", "medu vada"],
    },

    dinner: {
      label: "Dinner inspiration",
      queries: ["khichdi", "dal makhani", "paneer"],
    },

    "late night": {
      label: "Late-night bites",
      queries: ["idli", "khichdi", "dosa"],
    },
  };

  return themes[period];
}

export async function getCityWeather(
  city: string
): Promise<WeatherSnapshot | null> {
  const key = city.trim().toLowerCase();

  const coordinates = CITY_COORDINATES[key];

  if (!coordinates) return null;

  const cached = weatherCache.get(key);

  if (cached && cached.expires > Date.now()) {
    return cached.data;
  }

  try {
    const url = new URL(
      "https://api.open-meteo.com/v1/forecast"
    );

    url.searchParams.set(
      "latitude",
      String(coordinates[0])
    );

    url.searchParams.set(
      "longitude",
      String(coordinates[1])
    );

    url.searchParams.set(
      "current",
      "temperature_2m,weather_code,precipitation"
    );

    url.searchParams.set("timezone", "Asia/Kolkata");

    const response = await fetch(url, {
      signal: AbortSignal.timeout(3500),
      cache: "no-store",
    });

    if (!response.ok) {
      throw new Error("Weather service unavailable");
    }

    const data = weatherSchema.parse(
      await response.json()
    );

    const snapshot: WeatherSnapshot = {
      temperature_c: data.current.temperature_2m,
      weather_code: data.current.weather_code,
      precipitation_mm: data.current.precipitation,
      condition: weatherCondition(
        data.current.weather_code
      ),
      source_time: data.current.time,
    };

    weatherCache.set(key, {
      expires: Date.now() + 10 * 60 * 1000,
      data: snapshot,
    });

    return snapshot;
  } catch {
    // Weather is optional. Prevent repeated immediate
    // requests if the external service is unavailable.
    weatherCache.set(key, {
      expires: Date.now() + 60 * 1000,
      data: null,
    });

    return null;
  }
}

export async function getDiningContext(
  city: string,
  now: Date = new Date()
): Promise<DiningContext> {
  const period = getMealPeriod(now);
  const weather = await getCityWeather(city);

  return {
    city,
    period,
    weather,
    theme: chooseDiningTheme(period, weather),
    generated_at: now.toISOString(),
  };
}
