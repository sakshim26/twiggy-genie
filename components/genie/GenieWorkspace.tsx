"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  Sparkles,
  MessageCircle,
  SlidersHorizontal,
  MapPin,
  ShieldCheck,
  ShoppingBag,
  Truck,
  Users,
  Utensils,
  LogOut,
  RefreshCw,
  LoaderCircle,
} from "lucide-react";

import { api, setDemoToken, streamGenie } from "@/lib/frontend/api";

import {
  dietLabel,
  money,
  type User,
  type Cart,
  type Conversation,
  type PendingPreview,
  type ProfileFields,
} from "@/lib/frontend/types";

import ChatPanel, { type DisplayMessage } from "./ChatPanel";
import CartPanel from "./CartPanel";
import ProfileFieldsForm from "./ProfileFieldsForm";
import OrderHistory from "./OrderHistory";
import GroupOrders from "./GroupOrders";
import ExploreRestaurants from "./ExploreRestaurants";
import type { OrderPreference } from "@/lib/frontend/types";

interface Props {
  user: User;
  onUpdated: (user: User) => void;
  onLogout: () => void;
}

export default function GenieWorkspace({
  user,
  onUpdated,
  onLogout,
}: Props) {
  const [messages, setMessages] = useState<DisplayMessage[]>([]);
  const [cart, setCart] = useState<Cart | null>(null);
  const [pending, setPending] = useState<PendingPreview | null>(null);
  const [lastOrderId, setLastOrderId] = useState<string | null>(null);

  const [view, setView] = useState<"chat" | "profile" | "orders" | "group" | "explore">("chat");
  const [draft, setDraft] = useState<ProfileFields>(user);
  const [usual, setUsual] = useState<OrderPreference | null>(null);

  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [chatBusy, setChatBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  const lock = useRef(false);

  useEffect(() => {
    const invitation = new URLSearchParams(
      window.location.hash.slice(1)
    ).get("group");

    if (invitation) {
      setView("group");
    }
  }, []);

  const synchronize = useCallback(async (includeHistory: boolean) => {
    const [nextCart, conversation] = await Promise.all([
      api<Cart>("/api/cart"),
      api<Conversation>("/api/chat"),
    ]);

    setCart(nextCart);

    setPending(
      conversation.pending &&
      conversation.pending.total === nextCart.total &&
      (
        !conversation.pending.expires_at ||
        Date.parse(conversation.pending.expires_at) > Date.now()
      )
        ? conversation.pending
        : null,
    );

    if (conversation.last_order_id) {
      setLastOrderId(conversation.last_order_id);
    }

    if (includeHistory) {
      setMessages(
        conversation.messages
          .filter(message =>
            (message.role === "user" || message.role === "assistant") &&
            typeof message.content === "string",
          )
          .map(message => ({
            ...message,
            id: crypto.randomUUID(),
          })),
      );
    }

    setReady(true);
  }, []);

  useEffect(() => {
    void synchronize(true).catch(() => {
      setError("Could not load your conversation and cart.");
    });
  }, [synchronize]);

  useEffect(() => {
    let active = true;

    void api<{ preferences: OrderPreference[] }>(
      "/api/preferences/memory",
    )
      .then(result => {
        if (active) setUsual(result.preferences[0] ?? null);
      })
      .catch(() => {
        if (active) setUsual(null);
      });

    return () => {
      active = false;
    };
  }, [user.id, lastOrderId, view]);

  function acquire() {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setError("");
    return true;
  }

  function release() {
    lock.current = false;
    setBusy(false);
  }

  function updateAssistant(
    id: string,
    updater: (message: DisplayMessage) => DisplayMessage,
  ) {
    setMessages(previous =>
      previous.map(message =>
        message.id === id ? updater(message) : message,
      ),
    );
  }

  async function sendMessage(raw: string) {
    const message = raw.trim();

    if (!message || !ready || !acquire()) return;

    setView("chat");
    setChatBusy(true);
    setStatus("Understanding your request...");
    setPending(null);

    const messageId = crypto.randomUUID();
    const assistantId = crypto.randomUUID();

    setMessages(previous => [
      ...previous,
      {
        id: messageId,
        role: "user",
        content: message,
      },
      {
        id: assistantId,
        role: "assistant",
        content: "",
        tools: [],
      },
    ]);

    try {
      await streamGenie(message, event => {
        switch (event.type) {
          case "status":
            setStatus(event.message);
            break;

          case "text_delta":
            updateAssistant(assistantId, current => ({
              ...current,
              content: current.content + event.delta,
            }));
            break;

          case "tool_call":
            setStatus(event.name.replaceAll("_", " ") + "...");

            updateAssistant(assistantId, current => ({
              ...current,
              tools: [
                ...(current.tools ?? []),
                {
                  id: event.id,
                  name: event.name,
                  args: event.args,
                },
              ],
            }));
            break;

          case "tool_result":
            updateAssistant(assistantId, current => ({
              ...current,
              tools: (current.tools ?? []).map(tool =>
                tool.id === event.id
                  ? {
                      ...tool,
                      ok: event.ok,
                      summary: event.summary,
                      duration_ms: event.duration_ms,
                    }
                  : tool,
              ),
            }));
            break;

          case "cart": {
            const next = event.cart as Cart;

            if (
              next &&
              Array.isArray(next.items) &&
              typeof next.total === "number"
            ) {
              setCart(next);
            }
            break;
          }

          case "preview":
            setPending({
              total: event.total,
              stage: event.stage,
              requires_budget_confirmation:
                event.requires_budget_confirmation,
              requires_high_value_confirmation:
                event.requires_high_value_confirmation,
            });
            break;

          case "order":
            setLastOrderId(event.order_id);
            setPending(null);
            break;

          case "metrics":
            updateAssistant(assistantId, current => ({
              ...current,
              metrics: event,
            }));
            break;

          case "error":
            setError(event.message);

            updateAssistant(assistantId, current => ({
              ...current,
              content: current.content || event.message,
            }));
            break;

          case "done":
            setStatus("");
            break;
        }
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Genie could not complete the request.";

      setError(message);

      updateAssistant(assistantId, current => ({
        ...current,
        content: current.content || message,
      }));
    } finally {
      try {
        await synchronize(false);
      } catch {
        setPending(null);
        setReady(false);
        setError(
          "Could not refresh the cart. Refresh your workspace before confirming.",
        );
      }

      setStatus("");
      setChatBusy(false);
      release();
    }
  }

  async function mutateCart(payload: Record<string, unknown>) {
    if (!ready || !acquire()) return;

    setPending(null);

    try {
      const updated = await api<Cart>("/api/cart", {
        method: "POST",
        body: JSON.stringify(payload),
      });

      setCart(updated);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Cart update failed.",
      );

      try {
        setCart(await api<Cart>("/api/cart"));
      } catch {
        setReady(false);
      }
    } finally {
      release();
    }
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!acquire()) return;

    setPending(null);
    setSaved(false);

    try {
      await api("/api/profile", {
        method: "PATCH",
        body: JSON.stringify({
          display_name: draft.display_name,
          city: draft.city,
          address: draft.address,
          diet: draft.diet,
          allergens: draft.allergens,
          budget: draft.budget,
        }),
      });

      const { user: updated } =
        await api<{ user: User }>("/api/profile");

      onUpdated(updated);
      setDraft(updated);
      setCart(await api<Cart>("/api/cart"));
      setSaved(true);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Profile update failed.",
      );
    } finally {
      release();
    }
  }

  async function refreshWorkspace() {
    if (!acquire()) return;

    try {
      await synchronize(!ready);
    } catch (error) {
      setPending(null);
      setError(
        error instanceof Error ? error.message : "Refresh failed.",
      );
    } finally {
      release();
    }
  }

  async function logout() {
    if (!acquire()) return;

    try {
      await api("/api/auth/logout", { method: "POST" });
      setDemoToken(null);
      onLogout();
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Logout failed.",
      );
    } finally {
      release();
    }
  }

  return (
    <main className="genie-shell">
      <header className="genie-header">
        <div className="brand-lockup">
          <span className="brand-icon">
            <Sparkles size={22} />
          </span>
          <span>Twiggy <strong>Genie</strong></span>
        </div>

        <div className="header-actions">
          <span className="header-location">
            <MapPin size={17} /> {user.city}
          </span>

          <button
            type="button"
            className="icon-button"
            onClick={refreshWorkspace}
            disabled={busy}
            title="Refresh cart and profile session"
            aria-label="Refresh workspace"
          >
            <RefreshCw size={18} />
          </button>

          <a
            className="icon-button mobile-cart-link"
            href="#cart-panel"
            aria-label="Go to cart"
          >
            <ShoppingBag size={19} />
          </a>

          <button
            className="secondary-button compact-button"
            type="button"
            disabled={busy}
            onClick={logout}
          >
            <LogOut size={17} /> Sign out
          </button>
        </div>
      </header>

      {error && (
        <div className="workspace-error error-banner" role="alert">
          {error}
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setError("")}
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="genie-grid">
        <aside className="navigation-panel">
          <div className="navigation-user">
            <div className="user-initial">
              {user.display_name.charAt(0).toUpperCase()}
            </div>
            <div>
              <strong>{user.display_name}</strong>
              <small>{user.is_eval ? "Demo account" : "Personal account"}</small>
            </div>
          </div>

          <nav className="navigation-links" aria-label="Main navigation">
            <button
              type="button"
              className={view === "chat" ? "nav-button active" : "nav-button"}
              aria-current={view === "chat" ? "page" : undefined}
              disabled={busy && view === "group"}
              onClick={() => setView("chat")}
            >
              <MessageCircle size={19} /> Genie chat
            </button>

            <button
              type="button"
              className={view === "explore" ? "nav-button active" : "nav-button"}
              aria-current={view === "explore" ? "page" : undefined}
              disabled={busy || !ready}
              onClick={() => setView("explore")}
            >
              <Utensils size={19} /> Explore restaurants
            </button>

            <button
              type="button"
              className={view === "profile" ? "nav-button active" : "nav-button"}
              aria-current={view === "profile" ? "page" : undefined}
              disabled={busy}
              onClick={() => {
                setDraft(user);
                setSaved(false);
                setView("profile");
              }}
            >
              <SlidersHorizontal size={19} /> Preferences
            </button>

            <button
              type="button"
              className={view === "orders" ? "nav-button active" : "nav-button"}
              aria-current={view === "orders" ? "page" : undefined}
              disabled={busy}
              onClick={() => setView("orders")}
            >
              <ShoppingBag size={19} /> Order history
            </button>

            <button
              type="button"
              className={view === "group" ? "nav-button active" : "nav-button"}
              aria-current={view === "group" ? "page" : undefined}
              disabled={busy}
              onClick={() => setView("group")}
            >
              <Users size={19} /> Group orders
            </button>

            {lastOrderId && (
              <button
                type="button"
                className="nav-button"
                disabled={busy || !ready}
                onClick={() =>
                  sendMessage(`Track order ${lastOrderId}`)
                }
              >
                <Truck size={19} /> Track latest order
              </button>
            )}
          </nav>

          <div className="nav-profile">
            <h3><ShieldCheck size={16} /> Your preferences</h3>

            <dl>
              <div>
                <dt>Diet</dt>
                <dd>{dietLabel(user.diet)}</dd>
              </div>

              <div>
                <dt>Allergens to avoid</dt>
                <dd>
                  {user.allergens.length
                    ? user.allergens
                        .map(item => item.replaceAll("_", " "))
                        .join(", ")
                    : "None selected"}
                </dd>
              </div>

              <div>
                <dt>Default budget</dt>
                <dd>{money(user.budget)}</dd>
              </div>

              <div>
                <dt>Delivery location</dt>
                <dd>{user.city}</dd>
              </div>
            </dl>
          </div>

          <div className="nav-footer">
            <ShieldCheck size={17} />
            <span>Simulated food ordering</span>
          </div>
        </aside>

        {view === "chat" ? (
          <ChatPanel
            user={user}
            messages={messages}
            busy={chatBusy}
            status={status}
            disabled={!ready || busy}
            onSend={sendMessage}
            lastOrderId={lastOrderId}
            usual={usual}
            onOpenOrders={() => {
              if (!busy) setView("orders");
            }}
          />
        ) : view === "explore" ? (
          <ExploreRestaurants
            key={`${user.id}:${user.profile_version}`}
            user={user}
            cart={cart}
            disabled={!ready || busy}
            onChangeCity={() => {
              setDraft(user);
              setSaved(false);
              setView("profile");
            }}
            onAdd={dishId =>
              void mutateCart({
                operation: "add",
                dish_id: dishId,
                quantity: 1,
              })
            }
          />
        ) : view === "orders" ? (
          <OrderHistory
            disabled={busy}
            onReorder={orderId => {
              void sendMessage(`Reorder order ${orderId}`);
            }}
          />
        ) : view === "group" ? (
          <GroupOrders
            key={user.id}
            user={user}
            disabled={!ready || busy}
            hasPersonalCart={Boolean(cart?.items.length)}
            beginAction={acquire}
            endAction={release}
            onTransferred={snapshot => {
              setCart(snapshot);
              setPending(null);
              setView("chat");
            }}
            onTransferFailure={async () => {
              try {
                await synchronize(false);
              } catch {
                setPending(null);
                setReady(false);
                setError("Refresh your workspace before checking out.");
              }
            }}
          />
        ) : (
          <section className="preferences-panel">
            <h2>Your preferences</h2>
            <p className="muted">
              Changes apply to future searches and checkout verification.
            </p>

            <form className="auth-form" onSubmit={saveProfile}>
              <ProfileFieldsForm
                value={draft}
                onChange={setDraft}
              />

              {saved && (
                <p className="success-banner" role="status">
                  Preferences saved.
                </p>
              )}

              <button
                className="primary-button"
                type="submit"
                disabled={busy}
              >
                {busy ? "Saving..." : "Save preferences"}
              </button>
            </form>
          </section>
        )}

        <CartPanel
          cart={cart}
          pending={pending}
          disabled={!ready || busy}
          onQuantity={(dishId, quantity) =>
            void mutateCart(
              quantity === 0
                ? { operation: "remove", dish_id: dishId }
                : { operation: "set", dish_id: dishId, quantity },
            )
          }
          onClear={() => void mutateCart({ operation: "clear" })}
          onReview={() => void sendMessage("Checkout")}
          onApprove={() => void sendMessage("yes")}
          onDecline={() => void sendMessage("no")}
        />
      </div>

      {!ready && !error && (
        <div className="workspace-loading" role="status">
          <LoaderCircle className="spin" size={18} />
          Loading your cart and conversation...
        </div>
      )}
    </main>
  );
}
