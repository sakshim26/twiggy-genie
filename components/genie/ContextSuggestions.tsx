"use client";

import { useEffect, useState } from "react";

import {
  CloudRain,
  CloudSun,
  Clock3,
  ArrowRight,
} from "lucide-react";

import { api } from "@/lib/frontend/api";

import type {
  DiningContext,
} from "@/lib/context/dining";

interface Props {
  userId: string;
  city: string;
  disabled: boolean;
  onSuggest: () => void;
}

export default function ContextSuggestions({
  userId,
  city,
  disabled,
  onSuggest,
}: Props) {
  const [context, setContext] =
    useState<DiningContext | null>(null);

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const result =
          await api<DiningContext>("/api/context");

        if (active) setContext(result);
      } catch {
        if (active) setContext(null);
      }
    }

    void load();

    const timer = window.setInterval(
      load,
      10 * 60 * 1000
    );

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [userId, city]);

  if (!context || context.city !== city) {
    return null;
  }

  const weather = context.weather;

  const rainy =
    weather &&
    (
      weather.precipitation_mm > 0 ||
      weather.condition.toLowerCase().includes("rain")
    );

  return (
    <div className="context-suggestion">
      <div className="context-info">
        <span className="context-icon">
          {!weather
            ? <Clock3 size={20} />
            : rainy
              ? <CloudRain size={20} />
              : <CloudSun size={20} />}
        </span>

        <div className="context-copy">
          <strong>{context.theme.label}</strong>

          <span className="context-detail">
            {context.city}
            {" · "}
            {context.period}

            {weather && (
              <>
                {" · "}
                {Math.round(weather.temperature_c)}°C
                {" · "}
                {weather.condition}
              </>
            )}
          </span>

          {weather ? (
            <a
              className="context-source"
              href="https://open-meteo.com/"
              target="_blank"
              rel="noreferrer"
            >
              Weather data by Open-Meteo
            </a>
          ) : (
            <span className="context-source">
              Time-based suggestions
            </span>
          )}
        </div>
      </div>

      <button
        type="button"
        className="context-action"
        disabled={disabled}
        onClick={onSuggest}
      >
        Suggest food
        <ArrowRight size={15} />
      </button>
    </div>
  );
}
