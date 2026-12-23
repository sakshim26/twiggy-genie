"use client";

import { useState, type FormEvent } from "react";
import {
  ArrowRight,
  Sparkles,
  ShieldCheck,
  Utensils,
  LoaderCircle,
} from "lucide-react";

import { api, setDemoToken } from "@/lib/frontend/api";
import type { ProfileFields, User } from "@/lib/frontend/types";
import ProfileFieldsForm from "./ProfileFieldsForm";

const INITIAL_PROFILE: ProfileFields = {
  display_name: "",
  diet: "veg",
  allergens: [],
  city: "Bengaluru",
  address: "",
  budget: 500,
};

export default function AuthScreen({
  onAuthenticated,
}: {
  onAuthenticated: (user: User) => void;
}) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [profile, setProfile] = useState(INITIAL_PROFILE);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    setBusy(true);
    setError("");

    try {
      setDemoToken(null);

      const payload =
        mode === "signup"
          ? { ...profile, email, password }
          : { email, password };

      const result = await api<{ user: User }>(
        `/api/auth/${mode}`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      );

      setPassword("");
      onAuthenticated(result.user);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Authentication failed.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function startDemo() {
    if (busy) return;

    setBusy(true);
    setError("");

    try {
      setDemoToken(null);

      const { token } = await api<{ token: string }>(
        "/api/eval/token",
        {
          method: "POST",
          body: JSON.stringify({
            diet: "veg",
            allergens: [],
            city: "Bengaluru",
            budget: 500,
          }),
        },
      );

      setDemoToken(token);

      const result = await api<{ user: User }>("/api/profile");
      onAuthenticated(result.user);
    } catch (error) {
      setDemoToken(null);
      setError(
        error instanceof Error ? error.message : "Could not start demo.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-layout">
      <aside className="auth-brand">
        <div className="brand-lockup">
          <span className="brand-icon">
            <Sparkles size={23} />
          </span>
          <span>Twiggy <strong>Genie</strong></span>
        </div>

        <div className="brand-content">
          <div className="brand-symbol">
            <Utensils size={46} strokeWidth={1.4} />
          </div>

          <h1>
            Good food.
            <br />
            <span>Smarter choices.</span>
          </h1>

          <p>
            Tell Genie what you are craving. Discover meals
            that match your taste, dietary preferences,
            budget and delivery needs.
          </p>

          <div className="brand-safety">
            <ShieldCheck size={22} />
            <span>Your cart stays in your control.</span>
          </div>
        </div>

        <p className="brand-footer">
          AI-assisted ordering. Simulated deliveries.
        </p>
      </aside>

      <section className="auth-main">
        <div className="auth-card">
          <div className="auth-heading">
            <h2>
              {mode === "login" ? "Welcome back" : "Create your account"}
            </h2>

            <p className="muted">
              {mode === "login"
                ? "Sign in to your personal food assistant."
                : "Set your preferences for a personalized experience."}
            </p>
          </div>

          <div className="auth-tabs">
            <button
              type="button"
              disabled={busy}
              className={mode === "login" ? "active" : ""}
              onClick={() => {
                setMode("login");
                setError("");
              }}
            >
              Sign in
            </button>

            <button
              type="button"
              disabled={busy}
              className={mode === "signup" ? "active" : ""}
              onClick={() => {
                setMode("signup");
                setError("");
              }}
            >
              Sign up
            </button>
          </div>

          <form className="auth-form" onSubmit={submit}>
            {mode === "signup" && (
              <ProfileFieldsForm
                value={profile}
                onChange={setProfile}
              />
            )}

            <label className="field">
              <span>Email address</span>
              <input
                required
                type="email"
                maxLength={254}
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="name@example.com"
                autoComplete="email"
              />
            </label>

            <label className="field">
              <span>Password</span>
              <input
                required
                type="password"
                minLength={mode === "signup" ? 10 : 1}
                maxLength={128}
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder={
                  mode === "signup"
                    ? "At least 10 characters"
                    : "Enter your password"
                }
                autoComplete={
                  mode === "signup"
                    ? "new-password"
                    : "current-password"
                }
              />
            </label>

            {error && (
              <p className="error-banner" role="alert">
                {error}
              </p>
            )}

            <button
              className="primary-button"
              disabled={busy}
              type="submit"
            >
              {busy ? (
                <LoaderCircle className="spin" size={18} />
              ) : (
                <>
                  {mode === "login" ? "Sign in" : "Create account"}
                  <ArrowRight size={18} />
                </>
              )}
            </button>
          </form>

          <div className="auth-divider">
            <span />
            or
            <span />
          </div>

          <button
            className="secondary-button"
            type="button"
            disabled={busy}
            onClick={startDemo}
          >
            <Sparkles size={18} />
            Try Genie instantly
          </button>

          <p className="demo-note">
            No registration required. Starts a fresh demo account
            with a vegetarian profile in Bengaluru and a default
            budget of INR 500.
          </p>
        </div>
      </section>
    </main>
  );
}
