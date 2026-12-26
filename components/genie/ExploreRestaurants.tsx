"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Clock3,
  LoaderCircle,
  MapPin,
  Plus,
  Search,
  ShieldCheck,
  Star,
  Utensils,
} from "lucide-react";

import { api } from "@/lib/frontend/api";
import {
  dietLabel,
  money,
  type Cart,
  type User,
} from "@/lib/frontend/types";

interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  allergens: string[];
  price: number;
  rating: number;
  orderable: boolean;
  delivery_eta_minutes: number;
}

interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  is_open: boolean;
}

interface SearchRestaurant extends Restaurant {
  matching_dish_count: number;
  dishes: Dish[];
}

interface SearchResult {
  restaurants: SearchRestaurant[];
  total_restaurants: number;
  total_matching_dishes: number;
  unverified_allergens: string[];
}

interface MenuResult {
  restaurant: Restaurant;
  dishes: Dish[];
  total_menu_items: number;
  matching_dishes: number;
  unverified_allergens: string[];
}

type Sort = "relevance" | "price" | "rating" | "eta";

interface Filters {
  query: string;
  maxPrice: string;
  sort: Sort;
}

const DEFAULT_FILTERS: Filters = {
  query: "",
  maxPrice: "",
  sort: "relevance",
};

interface Props {
  user: User;
  cart: Cart | null;
  disabled: boolean;
  onChangeCity: () => void;
  onAdd: (dishId: string) => void;
}

export default function ExploreRestaurants({
  user,
  cart,
  disabled,
  onChangeCity,
  onAdd,
}: Props) {
  const [draft, setDraft] = useState<Filters>(DEFAULT_FILTERS);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [results, setResults] = useState<SearchResult | null>(null);
  const [menu, setMenu] = useState<MenuResult | null>(null);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const activeLimit = cart?.constraints?.max_total;
  const remaining = activeLimit === undefined
    ? undefined
    : Math.max(0, activeLimit - (cart?.total ?? 0));

  const allergens = Array.from(new Set([
    ...user.allergens,
    ...(cart?.constraints?.exclude_allergens ?? []),
  ]));

  const requestBody = JSON.stringify({
    city: user.city,
    query: filters.query.trim() || undefined,
    max_price: filters.maxPrice
      ? Number(filters.maxPrice)
      : undefined,
    sort_by: filters.sort,
    diet: cart?.constraints?.diet,
    exclude_allergens: cart?.constraints?.exclude_allergens,
    max_eta_minutes: cart?.constraints?.max_eta_minutes,
    limit: 30,
    dishes_per_restaurant: 4,
    ...(selectedId ? { restaurant_id: selectedId } : {}),
  });

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      setLoading(true);
      setError("");
      setResults(null);
      setMenu(null);

      try {
        const options: RequestInit = {
          method: "POST",
          body: requestBody,
          signal: controller.signal,
        };

        if (selectedId) {
          const response = await api<MenuResult>(
            "/api/restaurants/menu",
            options,
          );

          if (!controller.signal.aborted) setMenu(response);
        } else {
          const response = await api<SearchResult>(
            "/api/restaurants/search",
            options,
          );

          if (!controller.signal.aborted) setResults(response);
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : "Could not load restaurants.",
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => controller.abort();
  }, [requestBody, selectedId, revision]);

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSelectedId(null);
    setFilters({ ...draft });
    setRevision(value => value + 1);
  }

  function reset() {
    setDraft(DEFAULT_FILTERS);
    setFilters(DEFAULT_FILTERS);
    setSelectedId(null);
    setRevision(value => value + 1);
  }

  const unverified = menu?.unverified_allergens
    ?? results?.unverified_allergens
    ?? [];

  return (
    <section className="explore-panel">
      <header className="explore-heading">
        <div>
          <h2><Utensils size={24} /> Explore restaurants</h2>
          <p className="muted">
            Discover food that matches your preferences.
          </p>
        </div>
        <button
          type="button"
          className="secondary-button compact-button"
          disabled={disabled}
          onClick={onChangeCity}
        >
          <MapPin size={16} /> {user.city} - Change
        </button>
      </header>

      <div className="explore-safety">
        <ShieldCheck size={20} />
        <div>
          <strong>{dietLabel(user.diet)} catalogue matches</strong>
          <p>
            {allergens.length
              ? `Excluding: ${allergens.map(a =>
                  a.replaceAll("_", " ")
                ).join(", ")}`
              : "No allergens selected"}
          </p>
          {cart?.constraints?.diet && (
            <p>
              Active cart diet: {dietLabel(cart.constraints.diet)}
            </p>
          )}
          {remaining !== undefined && (
            <p>Remaining active spending limit: {money(remaining)}</p>
          )}
        </div>
      </div>

      <form className="explore-filters" onSubmit={search}>
        <label className="field explore-query">
          <span>Search</span>
          <input
            value={draft.query}
            maxLength={200}
            placeholder="Restaurant, cuisine or dish"
            onChange={e =>
              setDraft({ ...draft, query: e.target.value })
            }
          />
        </label>

        <label className="field">
          <span>Max dish price (INR)</span>
          <input
            type="number"
            min={1}
            max={100000}
            step={1}
            placeholder="Any price"
            value={draft.maxPrice}
            onChange={e =>
              setDraft({ ...draft, maxPrice: e.target.value })
            }
          />
        </label>

        <label className="field">
          <span>Sort by</span>
          <select
            value={draft.sort}
            onChange={e =>
              setDraft({ ...draft, sort: e.target.value as Sort })
            }
          >
            <option value="relevance">Recommended</option>
            <option value="price">Lowest dish price</option>
            <option value="rating">Top dish ratings</option>
            <option value="eta">Fastest delivery</option>
          </select>
        </label>

        <button
          className="primary-button"
          type="submit"
          disabled={loading}
        >
          <Search size={17} /> Search
        </button>

        <button
          className="secondary-button"
          type="button"
          onClick={reset}
          disabled={loading}
        >
          Reset
        </button>
      </form>

      {selectedId && (
        <button
          className="explore-back"
          type="button"
          onClick={() => setSelectedId(null)}
        >
          <ArrowLeft size={17} /> All matching restaurants
        </button>
      )}

      {loading && (
        <div className="explore-state" role="status">
          <LoaderCircle size={22} className="spin" />
          Loading catalogue matches...
        </div>
      )}

      {error && (
        <div className="error-banner" role="alert">
          <p>{error}</p>
          <button
            className="secondary-button"
            type="button"
            onClick={() => setRevision(value => value + 1)}
          >
            Try again
          </button>
        </div>
      )}

      {!loading && unverified.length > 0 && (
        <p className="error-banner" role="alert">
          The catalogue cannot verify these allergens:
          {" "}{unverified.join(", ")}.
        </p>
      )}

      {!loading && results && (
        <>
          <div className="explore-results-heading">
            <strong>{results.total_restaurants} matching restaurants</strong>
            <span className="muted small">Open restaurants only</span>
          </div>

          {results.restaurants.length === 0 ? (
            <div className="explore-state">
              <Search size={24} />
              <strong>No matching restaurants found</strong>
              <p>
                Try another search or price filter.
                Your dietary restrictions remain active.
              </p>
            </div>
          ) : (
            <div className="explore-grid">
              {results.restaurants.map(restaurant => {
                const sample = restaurant.dishes[0];

                return (
                  <article
                    className="explore-restaurant"
                    key={restaurant.id}
                  >
                    <div className="explore-restaurant-top">
                      <div className="explore-icon">
                        <Utensils size={23} />
                      </div>
                      <div className="explore-restaurant-name">
                        <h3>{restaurant.name}</h3>
                        <p>{restaurant.cuisine}</p>
                      </div>
                      <span className="explore-rating">
                        <Star size={14} /> {restaurant.rating}
                      </span>
                    </div>

                    <p className="explore-match-count">
                      {restaurant.matching_dish_count} matching dishes
                    </p>

                    {sample && (
                      <div className="explore-sample">
                        <span className="muted small">Menu example</span>
                        <strong>{sample.name}</strong>
                        <span>
                          {money(sample.price)} - <Clock3 size={13} />
                          {" "}{sample.delivery_eta_minutes} min
                        </span>
                      </div>
                    )}

                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => setSelectedId(restaurant.id)}
                    >
                      View menu <ArrowRight size={16} />
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {!loading && menu && (
        <>
          <div className="explore-menu-heading">
            <h3>{menu.restaurant.name}</h3>
            <p className="muted">
              {menu.restaurant.cuisine} - {menu.restaurant.city}
            </p>
            <p className="small">
              {menu.matching_dishes} matching menu items
              {menu.restaurant.is_open ? " - Open" : " - Closed"}
            </p>
          </div>

          {menu.dishes.length === 0 && (
            <div className="explore-state">
              No menu items match your current restrictions and filters.
            </div>
          )}

          <div className="explore-menu">
            {menu.dishes.map(dish => {
              const quantity = cart?.items.find(
                item => item.id === dish.id
              )?.quantity ?? 0;

              const overLimit =
                remaining !== undefined && dish.price > remaining;

              return (
                <article className="explore-dish" key={dish.id}>
                  <div className="explore-dish-info">
                    <span className="explore-diet">
                      {dish.jain_friendly
                        ? "Jain-friendly"
                        : dish.veg_type === "veg"
                          ? "Vegetarian"
                          : dish.veg_type === "egg"
                            ? "Contains egg"
                            : "Non-vegetarian"}
                    </span>

                    <h4>{dish.name}</h4>

                    <div className="explore-dish-meta">
                      <strong>{money(dish.price)}</strong>
                      <span><Star size={13} /> {dish.rating}</span>
                      <span>
                        <Clock3 size={13} />
                        {dish.delivery_eta_minutes} min
                      </span>
                    </div>

                    {dish.allergens.length > 0 && (
                      <p className="muted small">
                        Listed allergens: {dish.allergens.map(a =>
                          a.replaceAll("_", " ")
                        ).join(", ")}
                      </p>
                    )}

                    {quantity > 0 && (
                      <p className="explore-in-cart">
                        {quantity} in your cart
                      </p>
                    )}

                    {overLimit && (
                      <p className="muted small">
                        Exceeds remaining active spending limit
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    className="primary-button compact-button"
                    disabled={
                      disabled ||
                      !dish.orderable ||
                      !menu.restaurant.is_open ||
                      overLimit ||
                      unverified.length > 0
                    }
                    onClick={() => onAdd(dish.id)}
                    aria-label={`Add ${dish.name} to cart`}
                  >
                    <Plus size={16} />
                    {dish.orderable && menu.restaurant.is_open
                      ? "Add"
                      : "Unavailable"}
                  </button>
                </article>
              );
            })}
          </div>
        </>
      )}

      <p className="muted small">
        Simulated catalogue. Restrictions and delivery estimates are
        based on the dataset. Orders require separate confirmation.
      </p>
    </section>
  );
}
