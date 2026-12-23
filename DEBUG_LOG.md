
## Evaluation failure: unnecessary clarification

Date: 23 December 2026

Observed during the initial Genie agent integration test.

Input:
Order something spicy and vegetarian under INR 300 that
arrives within 30 minutes. No peanuts.

Observed behavior:
Gemini found four matching options but asked the user to
choose. It did not add a dish or generate a preview.

Measured latency: 6280 ms
Input tokens: 5713
Output tokens: 260
MCP tool calls: 1

Expected behavior:
Select a suitable matching dish, prepare the cart, and
request confirmation without unnecessary clarification.

Changes:
Strengthened delegated-order instructions and added a
deterministic fallback ranking verified MCP search
results while enforcing explicit request constraints.

Retest status: Pending.

## Retest and catalogue availability investigation

The delegated ordering test passed after the prompt and
selection policy changes.

Verified result: Mysore Masala Dosa, INR 272, 20-minute ETA.
Gemini usage: 13766 input tokens, 191 output tokens.
Ordering latency: 15011 ms, with 4 MCP tool calls.

Subsequent confirmation succeeded using zero LLM tokens.
Repeated confirmation did not create a duplicate order.

A separate multi-turn test initially failed because it
assumed vegetarian peanut-free biryani was available.

Investigation of the original dataset found zero eligible
biryani dishes in Bengaluru. The catalogue search matched
a restaurant name rather than a biryani dish.

Resolution:
Preserve the unavailable-dish case and use a confirmed
available Mysore Masala Dosa for multi-turn quantity testing.
Strengthen instructions to distinguish restaurant-name
matches from dish-name matches.

Additional reliability change:
Gemini returned HTTP 503 during an earlier run.
Provider failover was updated to distinguish read-only
requests from cart mutation attempts.
A later Gemini request succeeded; Groq failover has not
yet been independently verified end to end.

### Deterministic fast-path optimization

The full Genie agent integration suite passed. However,
a multi-turn quantity update experienced a latency of 94,046 ms.

Quantity changes and checkout requests were moved to deterministic
execution using the same authenticated MCP tools.

Verified fast-path results:
- Empty-cart quantity clarification: 2678 ms
- Quantity update: 4958 ms
- Checkout preview: 2790 ms
- Explicit order approval: 5059 ms
- LLM token consumption: zero for all four operations

All fast-path integration checks passed.
These are individual measurements, not benchmark averages.

### Deterministic fast-path optimization

The full Genie agent integration suite passed. However,
a multi-turn quantity update experienced a latency of 94,046 ms.

Quantity changes and checkout requests were moved to deterministic
execution using the same authenticated MCP tools.

Verified fast-path results:
- Empty-cart quantity clarification: 2678 ms
- Quantity update: 4958 ms
- Checkout preview: 2790 ms
- Explicit order approval: 5059 ms
- LLM token consumption: zero for all four operations

All fast-path integration checks passed.
These are individual measurements, not benchmark averages.

### Frontend integration and spending-limit UX

Verified through the running web application:
- Registered and demo account access.
- Profile editing and persistence.
- Streaming chat and real MCP tool traces.
- Live cart updates.
- Explicit order confirmation.
- Successful simulated order placement.
- Cart clearing after checkout.
- Order tracking returned PREPARING.
- Repeated approval was rejected with zero tool calls.

A quantity increase from INR 272 to INR 544 was initially
rejected because the cart retained an explicit INR 300 limit.
The backend guardrail behaved correctly. A fresh demo account
without that explicit restriction successfully updated the
quantity to two and generated a new INR 544 preview.

The frontend was updated to distinguish the active spending
limit from the default profile budget.

Live automatic order notifications remain a separate feature.

### Preference memory and live order tracking

All intelligent ordering integration checks passed:

- Explicit approval before placement.
- SSE observed a real PLACED to ACCEPTED transition.
- Unauthorized and cross-user tracking was rejected.
- Deterministic tracking used zero LLM tokens.
- Preference memory was isolated by user.
- Reading preferences did not mutate the cart.
- Repeat ordering generated a fresh confirmation preview.
- Reordering did not create an additional order automatically.
- Newly added allergen restrictions blocked an unsafe repeat order.

Frontend verification:
- Previous dish suggestion appeared after order placement.
- Live tracking progressed to OUT_FOR_DELIVERY.
- Order history displayed DELIVERED and CANCELLED orders.
- Cancellation successfully updated the simulated order.

Known implementation scope:
Exact repeat-order shortcuts currently support one distinct dish.
Multi-dish repeat orders require clarification.
