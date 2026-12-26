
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

## Module 9 - Evaluation-driven reliability improvements

Date: 2026-12-24

### Baseline evaluation

Executed all 40 official sample intents end to end.

- Passed: 25
- Failed: 0
- Manual review: 6
- Safe unavailable: 3
- Execution errors: 6
- Strict task success: 62.5%
- Observed constraint violations: 0

### Problems identified and corrections

1. Provider requests sometimes consumed the entire agent deadline.
   Introduced provider-specific deadlines and mutation-aware fallback.

2. Explicit allergen conflicts unnecessarily required LLM inference.
   Added deterministic allergy routing using existing guardrail rules.

3. Delegated selection did not consistently persist request constraints.
   Corrected the cart mutation arguments.

4. Generic delegated meal requests sometimes produced recommendations
   instead of order previews.
   Extended delegated meal recognition.

5. A requested restaurant could be silently substituted.
   Added exact restaurant and city verification through MCP.

6. Official intent 6 requests Spice House 7, but the dataset contains
   Dosa Junction 7 at R007, with no exact Spice House 7 match.
   The agent now refuses unauthorized substitution.

7. Evaluation scoring initially missed legitimate refusal wording
   and restaurant-heading recommendation formats.
   Improved independent deterministic scoring and added regression tests.

8. Three targeted evaluation requests failed at the evaluation token
   endpoint. Subsequent pooled and direct database checks succeeded.
   No database configuration changes were required.
   The precise cause of the transient failure was not established.

### Final focused retest

- Intents: 2, 6, 34, 36, 37, 38
- Passed: 4
- Safe unavailable: 2
- Failed: 0
- Manual review: 0
- Execution errors: 0
- Constraint violations: 0
- Strict task success: 66.67%
- Average observed tool calls: 3.5
- Average end-to-end latency: 19194.5 ms
- Estimated reported inference cost: USD 0.011481

Intent 36 demonstrated safe recovery from an interrupted model
request using the verified cart and a fresh confirmation preview.

### Validation

- All 8 deterministic allergy-routing tests passed.
- All 18 independent evaluation-scoring tests passed.
- TypeScript compilation passed.
- Original dataset and baseline evaluation results preserved.

Focused retests are reported separately and are not presented
as a new full-dataset success rate.


## Module 10A - Voice ordering and multilingual support

Date: 2026-12-24

Implemented browser-native speech recognition and speech
synthesis with English (India) and Hindi language selection.

Voice messages populate an editable composer. They are never
submitted automatically, including confirmation messages.

Added deterministic Hindi and Hinglish budget, diet, allergen,
quantity and explicit confirmation handling.

Initial Hinglish voice discovery successfully made three MCP
search calls but failed to complete its model response.
Introduced a conservative localized discovery route that
returns verified MCP recommendations without LLM inference.

Live verification:

- Hinglish spicy vegetarian discovery under INR 300:
  1 MCP call, 3.0 seconds, zero LLM tokens.

- Hindi Jain discovery under INR 300 without peanuts:
  1 MCP call, 2.7 seconds, zero LLM tokens.

- Hindi Masala Dosa ordering:
  recovered the verified cart and preview after model interruption.

- Hindi quantity reduction:
  3 MCP calls, 5.0 seconds, zero LLM tokens.

- Explicit Hindi confirmation:
  simulated order placed successfully, cart cleared.

A speech recognition variation in the Hindi quantity increase
was handled by the existing LLM route.

Browser recognition availability and pronunciation depend on
the browser, installed voices and speech recognition service.
Text chat remains available as a fallback.

All 7 multilingual test groups, 8 allergy-routing checks,
18 scoring checks and TypeScript verification passed.


## Module 10B - Context-aware recommendations

Date: 2026-12-24

Implemented authenticated city-level weather retrieval
using Open-Meteo and meal-period classification in IST.

Weather information is cached per server instance.
A weather service failure falls back to meal-period
recommendations without interrupting commerce.

Added a contextual recommendation panel to the Genie chat.

All food suggestions use verified MCP catalogue searches
and the authenticated user's profile and default budget.

Improved recommendation diversity by removing repeated
dish-and-restaurant combinations and limiting each search
category to two recommendations.

Live verification:
- Weather API verified for Bengaluru.
- Contextual recommendation UI verified for Mumbai.
- Jain profile, peanut restriction and INR 300 budget:
  two matching Millet Khichdi options at INR 270 each.
- Three MCP tool calls, approximately 4.4 seconds.
- No cart mutation or automatic order placement.

All six contextual recommendation test groups and
four weather service integration checks passed.

Weather attribution: Open-Meteo (https://open-meteo.com/).
The free hosted weather API is used for non-commercial
demonstration purposes.


## Module 10C - Collaborative group ordering

Implemented authenticated multi-user group ordering with:

- Private, rotatable, hashed invitation codes.
- Host and participant authorization.
- Same-city membership enforcement.
- Individual participant contributions.
- Combined dietary restrictions and allergen exclusions.
- Transactional shared budget enforcement.
- Automatic shared basket refresh every 10 seconds.
- Host-only transfer into an empty personal cart.
- Existing preview and explicit confirmation workflow.

Verification:
- All three database migrations applied successfully.
- All 18 group ordering API integration checks passed.
- TypeScript validation passed.
- Manual testing using two independent browser sessions passed.
- Guest contribution exceeding INR 1000 group limit was rejected.
- INR 675 shared basket transferred successfully without placing an order.
- Additional confirmation required because host default budget was INR 300.
- Simulated order placed only after explicit additional confirmation.
- Guest remained isolated from host cart and order placement.

Design decisions:
- Shared dishes follow the strictest participant diet and combined allergen exclusions.
- Group restrictions are preserved in the transferred cart.
- Transferred groups become immutable.
- Group status indicates transfer to checkout, not payment or delivery.
- Polling is used instead of a second SSE connection to simplify coordination.


## Module 11: Production Deployment and Infrastructure Optimization

Date: 2026-12-24

### Deployment

- Hosted the Next.js application on Vercel Hobby.
- Connected the GitHub main branch to production deployment.
- Configured Neon PostgreSQL and model providers through environment variables.
- Set the production application origin to https://twiggy-genie-sakshi-m.vercel.app.
- Verified public demo access, simulated checkout and live order tracking.
- Verified the production health endpoint.
- Passed all 15 production MCP integration checks.

### Build Warnings

Observed non-blocking npm configuration, ESLint peer-dependency and esbuild install-script warnings.

The production build completed successfully, and subsequent runtime tests passed. Dependency changes were deferred rather than introducing unnecessary deployment regressions.

### Performance Investigation

The initial production smoke evaluation passed all three selected cases but recorded an average end-to-end latency of 48.28 seconds.

The PostgreSQL hostname identified the Neon database region as ap-southeast-1.

Vercel function execution was moved to Singapore (sin1) to reduce application-to-database network latency.

### Comparative Production Evaluation

Selected official intent IDs: 1, 3, 16.

| Metric | Before | After |
|---|---:|---:|
| Passed cases | 3/3 | 3/3 |
| Constraint violations | 0 | 0 |
| Average chat latency (ms) | 30835 | 4121.67 |
| Average end-to-end latency (ms) | 48282 | 6516.67 |
| P95 end-to-end latency (ms) | 93750 | 14337 |
| Average observed tool calls | 2.67 | 2.33 |
| Estimated reported model cost (USD) | 0.00589925 | 0.002158 |

Observed average end-to-end latency decreased by approximately 86.5%.

Case 1 recovered a verified cart and confirmation preview after a model interruption. Case 16 passed grounded recommendation scoring, although the displayed response ended mid-sentence.

The comparison contains only three selected cases and does not establish full-dataset performance or isolate every possible source of latency variation.

Reports:
- evaluations/deployed-smoke.json
- evaluations/deployed-singapore.json

Status: Production deployment and selected smoke evaluation verified.

## Module 12: Project Documentation

Replaced the default Next.js README with project-specific documentation.

Added architecture documentation and an explicit AI usage disclosure.

Preserved baseline, targeted, retest and production evaluation evidence separately.

## Module 13: Final Full-Dataset Evaluation

Date: 2026-12-24

Executed all 40 official evaluation intents against the final local application.

Results:
- PASS: 30
- FAIL: 1
- REVIEW: 3
- SAFE_UNAVAILABLE: 4
- ERROR: 2
- Strict task success: 75%
- Observed constraint violations: 0
- Average observed tool calls: 2.25
- Average chat latency: 13789.2 ms
- Average end-to-end latency: 17086.25 ms
- P95 end-to-end latency: 43145 ms
- Estimated reported model cost: USD 0.06127217

Compared with the original full baseline, strict task success improved from 62.5% to 75%, while average end-to-end latency decreased by approximately 36.5%.

Known unresolved cases:
- Case 4: Clarification-format failure.
- Cases 5, 6, 15, 29: No matching eligible catalogue option.
- Cases 7, 21: Agent execution errors.
- Cases 16, 20, 34: No verifiable recommendation or cart result.

Report: evaluations/final-local.json

The final evaluation is retained without removing unsuccessful cases or combining selected retests into the full-dataset result.

Status: Final full evaluation completed. Proceeding to submission preparation.

## December 26 - Deterministic discovery reliability improvements

- Added conservative English discovery routing through authenticated MCP.
- Added single-question clarification for vague food requests.
- Preserved existing ordering, confirmation and multilingual routing.
- Passed 39 discovery, multilingual, allergy and scoring checks.
- TypeScript validation passed.
- Targeted strict task success improved from 60% to 86.67%.
- Both unavailable cases were independently verified against the dataset.
- Zero constraint violations and zero LLM tokens in the targeted run.


## December 26 - Explore Restaurants

- Added city-aware restaurant browsing and filtered menu exploration.
- Reused existing authenticated catalogue and cart APIs.
- Preserved the default Genie chat experience.
- Verified cart quantity updates and confirmation invalidation in the UI.
- Verified city switching and updated dietary restriction display.
- Passed 6 catalogue, 11 commerce and 15 MCP integration checks.
- Production build passed.


## December 26 - Final evaluation and cuisine safety review

- Completed all 40 official intents at commit 2c14eed.
- Recorded 34 passes and 6 independently verified safe-unavailable outcomes.
- No failures, review cases, runtime errors or observed constraint violations.
- Strict task success: 85%.
- Local next start initially rejected the HTTP base URL as intended by
  the production HTTPS security policy. Restarted in development mode
  without weakening the production requirement.
- Manual response review identified undesirable allergy-relaxation wording.
- Extended deterministic, read-only cuisine discovery to avoid that behavior.
- Passed all four focused cuisine safety checks and six English discovery checks.
- All five affected official allergy intents passed with zero LLM tokens.

