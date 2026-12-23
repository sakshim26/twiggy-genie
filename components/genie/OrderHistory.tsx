"use client";

import { useCallback, useEffect, useState } from "react";
import {
  History,
  RefreshCw,
  ShoppingBag,
} from "lucide-react";

import { api } from "@/lib/frontend/api";
import { money, type OrderSummary } from "@/lib/frontend/types";

import LiveOrderCard, {
  statusLabel,
} from "./LiveOrderCard";

interface Props {
  disabled: boolean;
  onReorder: (orderId: string) => void;
}

export default function OrderHistory({
  disabled,
  onReorder,
}: Props) {
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  const load = useCallback(async () => {
    try {
      setError("");

      const result = await api<{ orders: OrderSummary[] }>(
        "/api/orders",
      );

      setOrders(result.orders);

      setSelected(previous =>
        previous && result.orders.some(order => order.order_id === previous)
          ? previous
          : result.orders[0]?.order_id ?? null,
      );
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Could not load order history.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const updateOrder = useCallback((next: OrderSummary) => {
    setOrders(previous =>
      previous.map(order =>
        order.order_id === next.order_id
          ? { ...order, status: next.status }
          : order,
      ),
    );
  }, []);

  async function cancel(orderId: string) {
    if (cancelling || disabled) return;

    if (!window.confirm("Cancel this simulated order?")) return;

    setCancelling(true);
    setError("");

    try {
      await api("/api/orders/cancel", {
        method: "POST",
        body: JSON.stringify({ order_id: orderId }),
      });

      await load();

      setRevision(value => value + 1);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Cancellation failed.",
      );
    } finally {
      setCancelling(false);
    }
  }

  return (
    <section className="history-panel">
      <div className="history-heading">
        <div>
          <h2>
            <History size={22} /> Order history
          </h2>
          <p>View your previous and active orders.</p>
        </div>

        <button
          className="icon-button"
          type="button"
          title="Refresh orders"
          aria-label="Refresh orders"
          disabled={loading || cancelling}
          onClick={() => {
            setLoading(true);
            void load();
          }}
        >
          <RefreshCw size={17} />
        </button>
      </div>

      {error && (
        <p className="error-banner" role="alert">{error}</p>
      )}

      {loading && (
        <p className="muted small">Loading orders...</p>
      )}

      {!loading && !orders.length && (
        <div className="empty-cart">
          <div className="empty-cart-icon">
            <ShoppingBag size={30} />
          </div>
          <h3>No orders yet</h3>
          <p>Your orders will appear here after checkout.</p>
        </div>
      )}

      {!!orders.length && (
        <div className="history-order-list">
          {orders.map(order => (
            <button
              key={order.order_id}
              type="button"
              className={
                selected === order.order_id
                  ? "history-order selected"
                  : "history-order"
              }
              disabled={cancelling}
              onClick={() => setSelected(order.order_id)}
            >
              <div>
                <strong>
                  Order #{order.order_id.slice(0, 8)}
                </strong>

                <small>
                  {new Date(order.placed_at).toLocaleString(
                    "en-IN",
                    {
                      dateStyle: "medium",
                      timeStyle: "short",
                      timeZone: "Asia/Kolkata",
                    },
                  )}
                </small>

                <span className={`order-status ${order.status.toLowerCase()}`}>
                  {statusLabel(order.status)}
                </span>
              </div>

              <strong>{money(order.total)}</strong>
            </button>
          ))}
        </div>
      )}

      {selected && (
        <LiveOrderCard
          key={`${selected}:${revision}`}
          orderId={selected}
          disabled={disabled || cancelling}
          onCancel={orderId => void cancel(orderId)}
          onReorder={onReorder}
          onStatusChange={updateOrder}
        />
      )}
    </section>
  );
}

