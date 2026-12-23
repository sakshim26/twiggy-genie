"use client";

import { useEffect, useState } from "react";
import {
  Truck,
  Check,
  Clock3,
  RefreshCw,
  LoaderCircle,
  AlertCircle,
  PackageCheck,
} from "lucide-react";

import { streamOrder } from "@/lib/frontend/api";

import {
  money,
  type OrderStatus,
  type TrackedOrder,
} from "@/lib/frontend/types";

export const ORDER_STEPS: {
  status: OrderStatus;
  label: string;
}[] = [
  { status: "PLACED", label: "Placed" },
  { status: "ACCEPTED", label: "Accepted" },
  { status: "PREPARING", label: "Preparing" },
  { status: "OUT_FOR_DELIVERY", label: "Out for delivery" },
  { status: "DELIVERED", label: "Delivered" },
];

export function statusLabel(status: OrderStatus) {
  return ORDER_STEPS.find(step => step.status === status)?.label
    ?? "Cancelled";
}

function isTerminal(status: OrderStatus) {
  return status === "DELIVERED" || status === "CANCELLED";
}

interface Props {
  orderId: string;
  compact?: boolean;
  disabled?: boolean;
  onOpenOrders?: () => void;
  onCancel?: (orderId: string) => void;
  onReorder?: (orderId: string) => void;
  onStatusChange?: (order: TrackedOrder) => void;
}

export default function LiveOrderCard({
  orderId,
  compact = false,
  disabled = false,
  onOpenOrders,
  onCancel,
  onReorder,
  onStatusChange,
}: Props) {
  const [order, setOrder] = useState<TrackedOrder | null>(null);
  const [connection, setConnection] = useState<
    "connecting" | "live" | "reconnecting" | "complete" | "error"
  >("connecting");

  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function connect() {
      let failures = 0;

      setError("");
      setConnection("connecting");

      while (!controller.signal.aborted) {
        try {
          const terminal = await streamOrder(
            orderId,
            next => {
              if (controller.signal.aborted) return;

              setOrder(next);
              onStatusChange?.(next);
              setConnection(
                isTerminal(next.status) ? "complete" : "live",
              );
              setError("");
            },
            controller.signal,
          );

          failures = 0;

          if (controller.signal.aborted) return;

          if (terminal) {
            setConnection("complete");
            return;
          }

          setConnection("reconnecting");

          await new Promise(resolve => setTimeout(resolve, 400));
        } catch (error) {
          if (controller.signal.aborted) return;

          failures++;

          if (failures >= 3) {
            setConnection("error");
            setError(
              error instanceof Error
                ? error.message
                : "Could not load live order updates.",
            );
            return;
          }

          setConnection("reconnecting");

          await new Promise(resolve =>
            setTimeout(resolve, failures * 1500),
          );
        }
      }
    }

    void connect();

    return () => controller.abort();
  }, [orderId, retry, onStatusChange]);

  if (!order) {
    return (
      <div className="live-order-card">
        <div className="live-order-heading">
          <Truck size={20} />
          <strong>Order tracking</strong>

          {connection !== "error" && (
            <LoaderCircle className="spin" size={16} />
          )}
        </div>

        {error ? (
          <>
            <p className="error-banner">{error}</p>
            <button
              className="secondary-button"
              onClick={() => setRetry(value => value + 1)}
            >
              <RefreshCw size={15} /> Retry
            </button>
          </>
        ) : (
          <p className="muted small">Connecting to order updates...</p>
        )}
      </div>
    );
  }

  const index = ORDER_STEPS.findIndex(
    step => step.status === order.status,
  );

  const cancelled = order.status === "CANCELLED";
  const delivered = order.status === "DELIVERED";

  const canCancel = [
    "PLACED",
    "ACCEPTED",
    "PREPARING",
  ].includes(order.status);

  return (
    <section
      className={`live-order-card ${compact ? "live-order-compact" : ""}`}
      aria-label="Live order tracking"
    >
      <div className="live-order-heading">
        <span className="live-order-icon">
          {delivered ? <PackageCheck size={20} /> : <Truck size={20} />}
        </span>

        <div>
          <p className="live-order-label">
            {compact ? "Latest order" : "Order tracking"}
          </p>
          <strong aria-live="polite">
            {statusLabel(order.status)}
          </strong>
        </div>

        <span className={`tracking-badge ${connection}`}>
          {connection === "live"
            ? "Live"
            : connection === "complete"
              ? "Final status"
              : connection === "error"
                ? "Disconnected"
                : "Connecting"}
        </span>
      </div>

      {!cancelled && compact && (
        <div className="order-progress">
          {ORDER_STEPS.map((step, position) => (
            <span
              key={step.status}
              className={
                position <= index ? "progress-segment active" : "progress-segment"
              }
              title={step.label}
            />
          ))}
        </div>
      )}

      {cancelled && (
        <p className="cart-warning">
          <AlertCircle size={16} /> This order was cancelled.
        </p>
      )}

      <div className="order-card-summary">
        <span>{money(order.total)}</span>

        {!isTerminal(order.status) && (
          <span>
            <Clock3 size={13} />
            Original ETA: {order.delivery_eta_minutes} min
          </span>
        )}

        {compact && onOpenOrders && (
          <button
            className="text-button"
            type="button"
            disabled={disabled}
            onClick={onOpenOrders}
          >
            Order details
          </button>
        )}
      </div>

      {error && (
        <div className="order-connection-error">
          <p className="small">{error}</p>
          <button
            className="text-button"
            onClick={() => setRetry(value => value + 1)}
          >
            Reconnect
          </button>
        </div>
      )}

      {!compact && (
        <>
          {!cancelled && (
            <ol className="delivery-timeline">
              {ORDER_STEPS.map((step, position) => {
                const event = order.events.find(
                  entry => entry.status === step.status,
                );

                return (
                  <li
                    key={step.status}
                    className={
                      position <= index ? "timeline-step reached" : "timeline-step"
                    }
                  >
                    <span className="timeline-dot">
                      {position <= index ? (
                        <Check size={14} />
                      ) : (
                        <span />
                      )}
                    </span>

                    <div>
                      <strong>{step.label}</strong>

                      {event && (
                        <small>
                          {new Date(event.created_at).toLocaleTimeString(
                            "en-IN",
                            {
                              hour: "2-digit",
                              minute: "2-digit",
                              second: "2-digit",
                              timeZone: "Asia/Kolkata",
                            },
                          )}
                        </small>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}

          <div className="order-detail-items">
            <h3>Order items</h3>

            {order.items.map(item => (
              <div key={item.dish_id}>
                <span>
                  {item.quantity} × {item.dish_name}
                </span>
                <strong>{money(item.quantity * item.unit_price)}</strong>
              </div>
            ))}
          </div>

          <p className="muted small order-id">
            Order ID: {order.order_id}
          </p>

          <div className="order-detail-actions">
            {canCancel && onCancel && (
              <button
                className="secondary-button cancel-order-button"
                type="button"
                disabled={disabled}
                onClick={() => onCancel(order.order_id)}
              >
                Cancel order
              </button>
            )}

            {!cancelled && order.items.length === 1 && onReorder && (
              <button
                className="primary-button"
                type="button"
                disabled={disabled}
                onClick={() => onReorder(order.order_id)}
              >
                Reorder
              </button>
            )}
          </div>

          <p className="muted small">
            Delivery is simulated for demonstration.
          </p>
        </>
      )}
    </section>
  );
}

