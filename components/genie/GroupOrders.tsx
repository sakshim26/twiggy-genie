"use client";

import { useEffect, useState, useRef } from "react";
import {
  Users,
  Plus,
  Search,
  Copy,
  RefreshCw,
  ShieldCheck,
  ArrowRight,
  Minus,
  X,
} from "lucide-react";

import { api } from "@/lib/frontend/api";
import {
  money,
  dietLabel,
  type User,
  type Cart,
} from "@/lib/frontend/types";

import type { GroupView } from "@/lib/groups/service";

type GroupSummary = Pick<
  GroupView,
  "id" | "title" | "city" | "status" | "max_total"
>;

type SearchDish = Pick<
  GroupView["items"][number],
  "id" | "name" | "restaurant_name" |
  "price" | "delivery_eta_minutes" |
  "jain_friendly" | "veg_type"
>;

interface Props {
  user: User;
  disabled: boolean;
  hasPersonalCart: boolean;
  beginAction: () => boolean;
  endAction: () => void;
  onTransferred: (cart: Cart) => void;
  onTransferFailure: () => Promise<void>;
}

function groupRequest<T>(body: Record<string, unknown>) {
  return api<T>("/api/groups", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

function statusLabel(status: string) {
  switch (status) {
    case "OPEN": return "Open";
    case "TRANSFERRED": return "Sent to checkout";
    case "CANCELLED": return "Cancelled";
    case "EXPIRED": return "Expired";
    default: return status;
  }
}

function issueText(issue: unknown) {
  if (typeof issue === "string") return issue;

  if (
    issue &&
    typeof issue === "object" &&
    "message" in issue
  ) {
    return String(issue.message);
  }

  return "A group restriction needs attention.";
}

function invitationFromInput(input: string) {
  const text = input.trim();

  if (/^[A-Za-z0-9_-]{43}$/.test(text)) {
    return text;
  }

  try {
    const url = new URL(text);
    const code = new URLSearchParams(
      url.hash.slice(1)
    ).get("group");

    if (code && /^[A-Za-z0-9_-]{43}$/.test(code)) {
      return code;
    }
  } catch {
    // Invalid invitation format.
  }

  return null;
}

export default function GroupOrders({
  user,
  disabled,
  hasPersonalCart,
  beginAction,
  endAction,
  onTransferred,
  onTransferFailure,
}: Props) {
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [group, setGroup] = useState<GroupView | null>(null);
  const [title, setTitle] = useState("Group lunch");
  const [budget, setBudget] = useState(String(user.budget));
  const [inviteInput, setInviteInput] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<SearchDish[]>([]);
  const [searched, setSearched] = useState(false);
  const [searchKey, setSearchKey] = useState("");
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const actionLock = useRef(false);

  const blocked = disabled || working || loading;
  const groupId = group?.id;
  const groupStatus = group?.status;

  useEffect(() => {
    const controller = new AbortController();

    const code = new URLSearchParams(
      window.location.hash.slice(1)
    ).get("group");

    if (code) setInviteInput(code);

    void api<{ groups: GroupSummary[] }>("/api/groups", {
      signal: controller.signal,
    })
      .then(result => {
        if (!controller.signal.aborted) {
          setGroups(result.groups);
        }
      })
      .catch(err => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "Could not load groups.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [user.id]);

  useEffect(() => {
    if (
      !groupId ||
      groupStatus !== "OPEN" ||
      working ||
      disabled
    ) return;

    const controller = new AbortController();
    let inFlight = false;

    const timer = window.setInterval(async () => {
      if (inFlight || controller.signal.aborted) return;

      inFlight = true;

      try {
        const updated = await api<GroupView>(
          `/api/groups?group_id=${encodeURIComponent(groupId)}`,
          { signal: controller.signal }
        );

        if (!controller.signal.aborted) {
          setGroup(previous =>
            previous?.id === updated.id ? updated : previous
          );

          setGroups(previous =>
            previous.map(item =>
              item.id === updated.id ? updated : item
            )
          );
        }
      } catch {
        // Manual refresh remains available.
      } finally {
        inFlight = false;
      }
    }, 10000);

    return () => {
      window.clearInterval(timer);
      controller.abort();
    };
  }, [groupId, groupStatus, working, disabled]);

  function remember(updated: GroupView) {
    setGroup(updated);

    setGroups(previous => [
      updated,
      ...previous.filter(item => item.id !== updated.id),
    ]);
  }

  function resetSearch() {
    setQuery("");
    setMatches([]);
    setSearched(false);
    setSearchKey("");
  }

  async function run(operation: () => Promise<void>) {
    if (blocked || actionLock.current || !beginAction()) return;

    actionLock.current = true;
    setWorking(true);
    setError("");
    setNotice("");

    try {
      await operation();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Group request failed. Please try again."
      );
    } finally {
      actionLock.current = false;
      setWorking(false);
      endAction();
    }
  }

  function createGroup() {
    const amount = Number(budget);

    if (
      !title.trim() ||
      !Number.isInteger(amount) ||
      amount < 1 ||
      amount > 100000
    ) {
      setError("Enter a group name and a valid budget.");
      return;
    }

    void run(async () => {
      const result = await groupRequest<{
        group: GroupView;
        invite_code: string;
      }>({
        action: "create",
        title: title.trim(),
        max_total: amount,
      });

      remember(result.group);
      setInviteCode(result.invite_code);
      resetSearch();
      setNotice("Group created. Share the invitation with your friends.");
    });
  }

  function joinGroup() {
    const code = invitationFromInput(inviteInput);

    if (!code) {
      setError("Enter a valid group invitation link or code.");
      return;
    }

    void run(async () => {
      const result = await groupRequest<GroupView>({
        action: "join",
        invite_code: code,
      });

      remember(result);
      setInviteCode("");
      setInviteInput("");
      resetSearch();

      if (
        new URLSearchParams(window.location.hash.slice(1)).has("group")
      ) {
        window.history.replaceState(
          null,
          "",
          window.location.pathname + window.location.search
        );
      }

      setNotice("You joined the group.");
    });
  }

  function openGroup(id: string) {
    void run(async () => {
      const result = await api<GroupView>(
        `/api/groups?group_id=${encodeURIComponent(id)}`
      );

      if (group?.id !== id) {
        setInviteCode("");
        resetSearch();
      }

      remember(result);
    });
  }

  function refreshGroups() {
    void run(async () => {
      const result = await api<{ groups: GroupSummary[] }>(
        "/api/groups"
      );

      setGroups(result.groups);
    });
  }

  function searchFood() {
    if (!group) return;

    const id = group.id;
    const key = JSON.stringify(group.constraints);

    void run(async () => {
      const result = await groupRequest<{
        dishes: SearchDish[];
      }>({
        action: "search",
        group_id: id,
        query: query.trim(),
      });

      setMatches(result.dishes);
      setSearchKey(key);
      setSearched(true);
    });
  }

  function setQuantity(id: string, quantity: number) {
    if (!group) return;

    void run(async () => {
      const result = await groupRequest<GroupView>({
        action: "set_item",
        group_id: group.id,
        dish_id: id,
        quantity,
      });

      remember(result);
    });
  }

  function rotateInvitation() {
    if (!group) return;

    if (!window.confirm(
      "Generate a new invitation? The previous link will stop working."
    )) return;

    void run(async () => {
      const result = await groupRequest<{
        invite_code: string;
      }>({
        action: "invite",
        group_id: group.id,
      });

      setInviteCode(result.invite_code);
      setNotice("New invitation generated.");
    });
  }

  function closeGroup() {
    if (!group) return;

    const hosting = group.is_host;

    if (!window.confirm(
      hosting
        ? "Cancel this group? Participants will no longer be able to edit it."
        : "Leave this group and remove your contributions?"
    )) return;

    void run(async () => {
      const id = group.id;

      const result = await groupRequest<GroupView | { left: boolean }>({
        action: hosting ? "cancel" : "leave",
        group_id: id,
      });

      setInviteCode("");
      resetSearch();

      if (hosting && "status" in result) {
        remember(result);
        setNotice("Group cancelled.");
      } else {
        setGroups(previous =>
          previous.filter(item => item.id !== id)
        );
        setGroup(null);
        setNotice("You left the group.");
      }
    });
  }

  function transferGroup() {
    if (!group || hasPersonalCart) return;

    void run(async () => {
      try {
        const result = await groupRequest<{
          group: GroupView;
          cart: Cart;
        }>({
          action: "transfer",
          group_id: group.id,
        });

        remember(result.group);
        setInviteCode("");
        onTransferred(result.cart);
      } catch (err) {
        await onTransferFailure();
        throw err;
      }
    });
  }

  const invitationLink =
    inviteCode && typeof window !== "undefined"
      ? `${window.location.origin}/#group=${inviteCode}`
      : "";

  async function copyInvitation() {
    try {
      await navigator.clipboard.writeText(invitationLink);
      setNotice("Invitation copied.");
    } catch {
      setNotice("Select and copy the invitation link manually.");
    }
  }

  const open = group?.status === "OPEN";

  const validMatches =
    group && searchKey === JSON.stringify(group.constraints)
      ? matches.filter(dish =>
          dish.price <= group.remaining_budget
        )
      : [];

  return (
    <section className="preferences-panel group-panel">
      <header className="group-heading">
        <div>
          <h2><Users size={25} /> Group orders</h2>
          <p className="muted">
            Choose food together and check out as one group.
          </p>
        </div>

        <button
          type="button"
          className="icon-button"
          disabled={blocked}
          aria-label="Refresh groups"
          title="Refresh"
          onClick={() =>
            group ? openGroup(group.id) : refreshGroups()
          }
        >
          <RefreshCw size={18} />
        </button>
      </header>

      {error && (
        <div className="error-banner" role="alert">{error}</div>
      )}

      {notice && (
        <div className="success-banner" role="status">{notice}</div>
      )}

      {loading && <p className="muted">Loading groups...</p>}

      {!group ? (
        <>
          <form
            className="group-section group-form"
            onSubmit={event => {
              event.preventDefault();
              createGroup();
            }}
          >
            <h3>Create a group</h3>

            <label>
              Group name
              <input
                value={title}
                maxLength={80}
                required
                disabled={blocked}
                onChange={event => setTitle(event.target.value)}
              />
            </label>

            <label>
              Shared budget (INR)
              <input
                type="number"
                min={1}
                max={100000}
                required
                value={budget}
                disabled={blocked}
                onChange={event => setBudget(event.target.value)}
              />
            </label>

            <button
              type="submit"
              className="primary-button"
              disabled={blocked}
            >
              <Plus size={18} /> Create group in {user.city}
            </button>
          </form>

          <form
            className="group-section group-form"
            onSubmit={event => {
              event.preventDefault();
              joinGroup();
            }}
          >
            <h3>Join a group</h3>

            <label>
              Invitation link or code
              <input
                value={inviteInput}
                disabled={blocked}
                placeholder="Paste your invitation"
                onChange={event => setInviteInput(event.target.value)}
              />
            </label>

            <button
              type="submit"
              className="secondary-button"
              disabled={blocked || !inviteInput.trim()}
            >
              <Users size={17} /> Join group
            </button>
          </form>

          <div className="group-section">
            <h3>Your groups</h3>

            {!groups.length && !loading && (
              <p className="muted">No groups yet.</p>
            )}

            {groups.map(item => (
              <button
                type="button"
                key={item.id}
                className="group-list-button"
                disabled={blocked}
                onClick={() => openGroup(item.id)}
              >
                <div>
                  <strong>{item.title}</strong>
                  <small>{item.city} · {money(item.max_total)}</small>
                </div>

                <span className="group-status">
                  {statusLabel(item.status)}
                </span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <button
            type="button"
            className="group-back"
            disabled={blocked}
            onClick={() => {
              setGroup(null);
              setInviteCode("");
              resetSearch();
              setNotice("");
              setError("");
            }}
          >
            &larr; All groups
          </button>

          <div className="group-section">
            <div className="group-row">
              <div>
                <h3>{group.title}</h3>
                <p className="muted">{group.city}</p>
              </div>

              <span className="group-status">
                {statusLabel(group.status)}
              </span>
            </div>

            <div className="group-budget">
              <div>
                <small>Shared total</small>
                <strong>{money(group.total)}</strong>
              </div>
              <div>
                <small>Remaining</small>
                <strong>{money(group.remaining_budget)}</strong>
              </div>
            </div>

            <progress
              className="group-progress"
              max={group.max_total}
              value={Math.min(group.total, group.max_total)}
              aria-label="Group budget used"
            />

            <p className="muted">
              Budget: {money(group.max_total)}
            </p>
          </div>

          {open && group.is_host && (
            <div className="group-section group-form">
              <h3>Invite participants</h3>

              {invitationLink && (
                <>
                  <input
                    readOnly
                    value={invitationLink}
                    aria-label="Group invitation link"
                    onFocus={event => event.target.select()}
                  />

                  <button
                    type="button"
                    className="secondary-button"
                    disabled={blocked}
                    onClick={copyInvitation}
                  >
                    <Copy size={16} /> Copy invitation
                  </button>
                </>
              )}

              <button
                type="button"
                className="secondary-button"
                disabled={blocked}
                onClick={rotateInvitation}
              >
                Generate new invitation
              </button>

              <p className="muted">
                Anyone with a valid invitation can request to join.
                Share it privately.
              </p>
            </div>
          )}

          <div className="group-section">
            <h3>Participants ({group.members.length})</h3>

            <div className="group-members">
              {group.members.map(member => (
                <div className="group-member" key={member.id}>
                  <span className="group-avatar">
                    {member.name.charAt(0).toUpperCase()}
                  </span>
                  <span>
                    {member.name}
                    {member.is_you ? " (You)" : ""}
                    {member.is_host ? " · Host" : ""}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="group-section group-safety">
            <h3><ShieldCheck size={18} /> Shared restrictions</h3>

            <p>Diet: {dietLabel(group.constraints.diet ?? user.diet)}</p>

            <p>
              Avoid: {
                group.constraints.exclude_allergens?.length
                  ? group.constraints.exclude_allergens.join(", ")
                  : "None selected"
              }
            </p>

            <small>
              Every dish must respect all participants' catalogue
              restrictions.
            </small>

            {group.violations.map((issue, index) => (
              <div className="error-banner" key={index}>
                {issueText(issue)}
              </div>
            ))}
          </div>

          {open && (
            <div className="group-section">
              <h3>Find food for the group</h3>

              <form
                className="group-search"
                onSubmit={event => {
                  event.preventDefault();
                  searchFood();
                }}
              >
                <input
                  value={query}
                  placeholder="Search dishes or restaurants"
                  disabled={blocked}
                  maxLength={120}
                  onChange={event => setQuery(event.target.value)}
                />

                <button
                  type="submit"
                  className="primary-button"
                  disabled={blocked}
                >
                  <Search size={17} /> Search
                </button>
              </form>

              {searched && validMatches.length === 0 && (
                <p className="muted">
                  No eligible results for the current group.
                  Try a different search or refresh the results.
                </p>
              )}

              {validMatches.map(dish => {
                const ownItem = group.items.find(
                  item => item.id === dish.id && item.is_mine
                );

                return (
                  <div className="group-dish" key={dish.id}>
                    <div>
                      <strong>{dish.name}</strong>
                      <small>{dish.restaurant_name}</small>
                      <small>
                        {money(dish.price)} · {dish.delivery_eta_minutes} min
                      </small>
                    </div>

                    <button
                      type="button"
                      className="secondary-button"
                      disabled={
                        blocked ||
                        (ownItem?.quantity ?? 0) >= 100
                      }
                      onClick={() =>
                        setQuantity(
                          dish.id,
                          (ownItem?.quantity ?? 0) + 1
                        )
                      }
                    >
                      <Plus size={16} /> Add
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          <div className="group-section">
            <h3>Shared basket</h3>

            {!group.items.length && (
              <p className="muted">No contributions yet.</p>
            )}

            {group.items.map(item => (
              <div
                className="group-basket-item"
                key={`${item.contributor_id}-${item.id}`}
              >
                <div className="group-row">
                  <div>
                    <strong>{item.name}</strong>
                    <small>{item.restaurant_name}</small>
                    <small>
                      Added by {item.is_mine ? "you" : item.contributor_name}
                    </small>
                  </div>

                  <strong>{money(item.line_total)}</strong>
                </div>

                <div className="group-row">
                  <span>Quantity: {item.quantity}</span>

                  {open && item.is_mine && (
                    <div className="group-quantity">
                      <button
                        type="button"
                        disabled={blocked}
                        aria-label={`Decrease ${item.name}`}
                        onClick={() =>
                          setQuantity(item.id, item.quantity - 1)
                        }
                      >
                        <Minus size={15} />
                      </button>

                      <span>{item.quantity}</span>

                      <button
                        type="button"
                        disabled={blocked || item.quantity >= 100}
                        aria-label={`Increase ${item.name}`}
                        onClick={() =>
                          setQuantity(item.id, item.quantity + 1)
                        }
                      >
                        <Plus size={15} />
                      </button>

                      <button
                        type="button"
                        disabled={blocked}
                        aria-label={`Remove ${item.name}`}
                        onClick={() => setQuantity(item.id, 0)}
                      >
                        <X size={15} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          {open && group.is_host && (
            <div className="group-section group-checkout">
              <h3>Host checkout</h3>

              <p>
                Move the shared basket into your personal cart,
                then review and confirm the simulated order.
              </p>

              {hasPersonalCart && (
                <div className="error-banner">
                  Clear your personal cart before transferring this group.
                </div>
              )}

              <button
                type="button"
                className="primary-button"
                disabled={
                  blocked ||
                  hasPersonalCart ||
                  !group.items.length ||
                  group.violations.length > 0
                }
                onClick={transferGroup}
              >
                Prepare checkout · {money(group.total)}
                <ArrowRight size={17} />
              </button>

              <small>No order is placed during transfer.</small>
            </div>
          )}

          {open && !group.is_host && (
            <div className="group-section group-safety">
              Only the host can prepare checkout.
            </div>
          )}

          {group.status === "TRANSFERRED" && (
            <div className="group-section group-safety">
              The shared basket was transferred to the host's cart.
              Checkout and confirmation are handled by the host.
            </div>
          )}

          {open && (
            <button
              type="button"
              className="group-danger"
              disabled={blocked}
              onClick={closeGroup}
            >
              {group.is_host ? "Cancel group" : "Leave group"}
            </button>
          )}

          {open && (
            <p className="group-refresh-note">
              Shared basket refreshes every 10 seconds.
            </p>
          )}
        </>
      )}
    </section>
  );
}
