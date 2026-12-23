"use client";

import { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";

import AuthScreen from "@/components/genie/AuthScreen";
import GenieWorkspace from "@/components/genie/GenieWorkspace";

import {
  api,
  FrontendApiError,
  getDemoToken,
  setDemoToken,
} from "@/lib/frontend/api";

import type { User } from "@/lib/frontend/types";

export default function Home() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function restoreSession() {
      try {
        let result: { user: User };

        try {
          result = await api<{ user: User }>("/api/profile");
        } catch (error) {
          if (
            getDemoToken() &&
            error instanceof FrontendApiError &&
            error.status === 401
          ) {
            setDemoToken(null);
            result = await api<{ user: User }>("/api/profile");
          } else {
            throw error;
          }
        }

        if (active) setUser(result.user);
      } catch (error) {
        if (
          active &&
          !(error instanceof FrontendApiError && error.status === 401)
        ) {
          setError("Could not connect to Twiggy Genie. Please retry.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void restoreSession();

    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <main className="loading-screen">
        <LoaderCircle className="spin" size={32} />
        <p>Loading Twiggy Genie...</p>
      </main>
    );
  }

  if (error) {
    return (
      <main className="loading-screen">
        <p className="error-banner">{error}</p>
        <button
          className="primary-button compact-button"
          onClick={() => window.location.reload()}
        >
          Retry
        </button>
      </main>
    );
  }

  return user ? (
    <GenieWorkspace
      key={user.id}
      user={user}
      onUpdated={setUser}
      onLogout={() => setUser(null)}
    />
  ) : (
    <AuthScreen onAuthenticated={setUser} />
  );
}
