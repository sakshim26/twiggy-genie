"use client";

import {
  ShoppingBag,
  Minus,
  Plus,
  Trash2,
  Clock3,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
} from "lucide-react";

import {
  money,
  type Cart,
  type CartItem,
  type PendingPreview,
} from "@/lib/frontend/types";

interface Props {
  cart: Cart | null;
  pending: PendingPreview | null;
  disabled: boolean;
  onQuantity: (dishId: string, quantity: number) => void;
  onClear: () => void;
  onReview: () => void;
  onApprove: () => void;
  onDecline: () => void;
}

function itemId(item: CartItem) {
  return item.id || (item as CartItem & { dish_id?: string }).dish_id || "";
}

export default function CartPanel({
  cart,
  pending,
  disabled,
  onQuantity,
  onClear,
  onReview,
  onApprove,
  onDecline,
}: Props) {
  const items = cart?.items ?? [];
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);

  const validPreview =
    pending &&
    cart &&
    pending.total === cart.total &&
    (!pending.expires_at ||
      Date.parse(pending.expires_at) > Date.now());

  const hasViolations = Boolean(cart?.violations?.length);

  return (
    <aside className="cart-panel" id="cart-panel">
      <div className="cart-heading">
        <span className="cart-heading-icon">
          <ShoppingBag size={21} />
        </span>

        <div>
          <h2>Your cart</h2>
          <p>{itemCount} {itemCount === 1 ? "item" : "items"}</p>
        </div>
      </div>

      <div className="cart-content">
        {!items.length ? (
          <div className="empty-cart">
            <div className="empty-cart-icon">
              <ShoppingBag size={33} strokeWidth={1.4} />
            </div>

            <h3>Your cart is empty</h3>
            <p>Tell Genie what you would like to eat to get started.</p>
          </div>
        ) : (
          <>
            <div className="cart-items">
              {items.map(item => (
                <article className="cart-item" key={itemId(item)}>
                  <div className="cart-item-top">
                    <div>
                      <span
                        className={`diet-marker ${
                          item.veg_type === "veg" ? "vegetarian" : "other"
                        }`}
                        aria-label={item.veg_type}
                      >
                        <span />
                        {item.veg_type}
                      </span>

                      <h3>{item.name}</h3>
                      <p>{item.restaurant_name}</p>
                    </div>

                    <button
                      className="icon-button"
                      type="button"
                      title="Remove item"
                      aria-label={`Remove ${item.name}`}
                      disabled={disabled || !itemId(item)}
                      onClick={() => onQuantity(itemId(item), 0)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>

                  <div className="cart-item-bottom">
                    <div className="quantity-control">
                      <button
                        type="button"
                        aria-label={`Decrease ${item.name}`}
                        disabled={disabled || !itemId(item)}
                        onClick={() =>
                          onQuantity(itemId(item), item.quantity - 1)
                        }
                      >
                        <Minus size={14} />
                      </button>

                      <strong>{item.quantity}</strong>

                      <button
                        type="button"
                        aria-label={`Increase ${item.name}`}
                        disabled={
                          disabled ||
                          !itemId(item) ||
                          item.quantity >= 100
                        }
                        onClick={() =>
                          onQuantity(itemId(item), item.quantity + 1)
                        }
                      >
                        <Plus size={14} />
                      </button>
                    </div>

                    <strong>{money(item.line_total)}</strong>
                  </div>

                  {!!item.violations?.length && (
                    <p className="cart-warning">
                      <AlertTriangle size={15} />
                      This item conflicts with an active restriction.
                    </p>
                  )}
                </article>
              ))}
            </div>

            <button
              type="button"
              className="clear-cart"
              disabled={disabled}
              onClick={onClear}
            >
              <Trash2 size={14} /> Clear cart
            </button>

            <div className="eta-box">
              <Clock3 size={19} />
              <div>
                <span>Estimated delivery</span>
                <strong>{cart?.delivery_eta_minutes} minutes</strong>
              </div>
            </div>
          </>
        )}

        <div className="cart-totals">
          <div>
            <span>Order total</span>
            <strong>{money(cart?.total ?? 0)}</strong>
          </div>

          <div className="cart-budget">
            <span>Default budget</span>
            <span>{money(cart?.default_budget ?? 0)}</span>
          </div>

          {typeof cart?.constraints?.max_total === "number" && (
            <div className="cart-active-limit">
              <span>
                <ShieldCheck size={15} />
                Active spending limit
              </span>
              <strong>{money(cart.constraints.max_total)}</strong>
            </div>
          )}

          {cart?.over_default_budget && (
            <p className="cart-warning">
              <AlertTriangle size={16} />
              This exceeds your default budget.
            </p>
          )}

          {cart?.requires_high_value_confirmation && (
            <p className="cart-warning">
              <AlertTriangle size={16} />
              Orders above INR 2,000 require extra confirmation.
            </p>
          )}

          {hasViolations && (
            <p className="error-banner">
              Resolve cart restrictions before checkout.
            </p>
          )}
        </div>

        {validPreview && pending && !hasViolations ? (
          <div className="confirmation-card">
            <CheckCircle2 size={23} />

            <h3>
              {pending.stage === "additional_approval"
                ? "Additional confirmation"
                : "Confirm your order"}
            </h3>

            <p>
              {pending.stage === "additional_approval"
                ? "Please explicitly confirm the budget or high-value warning."
                : "Review your cart and confirm only when you are ready."}
            </p>

            <strong className="confirmation-total">
              {money(pending.total)}
            </strong>

            <button
              className="primary-button"
              type="button"
              disabled={disabled}
              onClick={onApprove}
            >
              {pending.stage === "additional_approval"
                ? "Yes, confirm again"
                : "Yes, place order"}
              <ArrowRight size={17} />
            </button>

            <button
              className="secondary-button"
              type="button"
              disabled={disabled}
              onClick={onDecline}
            >
              Not now
            </button>
          </div>
        ) : (
          <button
            className="primary-button"
            type="button"
            disabled={!items.length || disabled || hasViolations}
            onClick={onReview}
          >
            Review order <ArrowRight size={17} />
          </button>
        )}
      </div>

      <div className="cart-safety-note">
        <ShieldCheck size={18} />
        <span>
          Diet and allergen restrictions are checked by the backend.
          No real payments or deliveries.
        </span>
      </div>
    </aside>
  );
}


