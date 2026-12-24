# Twiggy Genie — System Architecture

## 1. Architectural Overview

Twiggy Genie separates language understanding from authoritative food-ordering operations.

The AI agent interprets requests and selects tools. The authenticated MCP server exposes typed operations, while deterministic commerce services and PostgreSQL enforce safety and transactional consistency.

```mermaid
flowchart TD
    U[User] --> UI[React and Next.js Workspace]
    UI --> API[Authenticated Application APIs]
    UI --> VOICE[Browser Speech Services]
    API --> AGENT[Genie Agent Controller]
    API --> GROUP[Group Ordering Service]

    AGENT --> ROUTER[Deterministic Intent and Safety Routing]
    AGENT --> GEMINI[Gemini]
    AGENT --> GROQ[Groq Fallback]
    AGENT --> MCPCLIENT[Authenticated MCP Client]

    MCPCLIENT -->|Streamable HTTP| MCPSERVER[MCP Server - /mcp]
    MCPSERVER --> POLICY[Constraints and Guardrails]
    POLICY --> COMMERCE[Catalogue, Cart and Checkout Services]
    API --> COMMERCE
    GROUP --> COMMERCE

    COMMERCE --> DB[(Neon PostgreSQL)]
    GROUP --> DB
    API --> DB
    API --> CONTEXT[Dining Context Service]
    CONTEXT --> WEATHER[Open-Meteo Weather API]

    API -->|Chat and Order SSE| UI
```

## 2. Application Layers

| Layer | Responsibility |
|---|---|
| components/genie | Authentication screens, chat, cart, profile, voice, context and group-order UI |
| app/api | Authenticated REST endpoints and streaming responses |
| app/mcp | MCP transport endpoint |
| lib/agent | Intent routing, model orchestration, tool execution, approval and recovery |
| lib/mcp | MCP tool registration and typed contracts |
| lib/commerce | Catalogue discovery, cart operations, checkout and order lifecycle |
| lib/guardrails | Deterministic policy enforcement |
| lib/auth | Account and session management |
| lib/groups | Collaborative ordering and shared constraints |
| lib/context | Time-of-day and weather context |
| lib/db | Database connection and transaction helpers |
| migrations | Versioned database schema |
| scripts | Database setup, integration tests and evaluation |
| evaluations | Reproducible evaluation evidence |

## 3. Agent Execution

1. The user submits a natural-language message.
2. The API authenticates the session and loads the current user profile.
3. The controller combines relevant request constraints with stored preferences.
4. Supported deterministic requests take an appropriate fast path.
5. Other requests are processed through the configured language model.
6. The agent connects to the authenticated MCP server and invokes typed tools.
7. Backend services return verified catalogue or transaction data.
8. Tool events, responses and cart updates are streamed to the frontend.
9. Conversation state is persisted for subsequent turns.

Deterministic paths are used where suitable to reduce unnecessary model calls and improve reliability.

Gemini is the primary configured provider and Groq is the fallback. Timeouts and mutation-aware recovery limit the risk of repeating cart changes after an interrupted model response.

## 4. MCP Integration

The MCP server uses the official Model Context Protocol SDK and Streamable HTTP.

The eight exposed tools are:

- search_restaurants
- get_menu
- add_to_cart
- view_cart
- preview_order
- place_order
- track_order
- cancel_order

Tool inputs are schema-validated. Requests are authenticated using bearer session tokens, and the user identity is derived from the authenticated session rather than model-supplied user identifiers.

The application agent communicates with this actual MCP endpoint instead of merely presenting ordinary function calls as MCP activity.

## 5. Safety Model

The language model is not the final authority for commerce operations.

### Constraint enforcement

- Dietary restrictions include vegetarian, Jain, eggetarian and non-vegetarian preferences.
- Allergen exclusions are combined with applicable stored user restrictions.
- Requested hard budgets and delivery-time limits are validated against actual cart data.
- Default budgets can require additional acknowledgment.
- Closed or otherwise ineligible restaurants and dishes cannot be treated as eligible order selections.

Constraints are checked in backend services, not solely in the system prompt.

### Prompt injection mitigation

Restaurant descriptions are treated as untrusted catalogue data. Raw descriptions are excluded from MCP recommendation outputs to reduce the attack surface presented to the language model.

This is a targeted mitigation, not a guarantee against every possible prompt injection.

## 6. Confirmation and Checkout

```mermaid
flowchart TD
    A[User request] --> B[Search and verified cart]
    B --> C[Validate and preview]
    C --> D[Wait for explicit confirmation]
    D --> E{User confirms?}
    E -->|No| F[Do not place order]
    E -->|Yes| G{Additional acknowledgment needed?}
    G -->|Yes| H[Request additional confirmation]
    H --> I{Confirmed again?}
    I -->|No| F
    I -->|Yes| J[Transactional checkout]
    G -->|No| J
    J --> K[Validate confirmation and current cart]
    K --> L[Consume confirmation and create simulated order]
    L --> M[Clear cart and update order history]
```

Order confirmations are:

- Bound to the authenticated user and cart.
- Bound to the cart and profile versions and a verified snapshot hash.
- Time-limited and single-use.
- Invalidated by incompatible state changes.

Orders above INR 2,000 or above the default user budget require additional acknowledgment.

The agent's language model cannot independently invoke order placement. Application-controlled approval handles explicit user confirmation. At the MCP and commerce layer, valid confirmation records and required acknowledgments are enforced transactionally.

## 7. Authentication and Data Isolation

- Authenticated user profiles and isolated carts.
- Random session tokens with hashed token storage.
- HttpOnly session cookies for standard browser authentication.
- Bearer authentication for MCP and isolated evaluation sessions.
- Ownership checks for carts, orders and confirmations.
- Origin checks on relevant application mutations.
- Environment-based secret configuration.

Cart and order operations use database transactions where atomicity is required.

## 8. Database Design

| Tables | Purpose |
|---|---|
| restaurants, dishes | Official food catalogue |
| users, sessions | Account information, profiles and authentication |
| carts, cart_items | Current shopping state |
| confirmations | Versioned, expiring checkout confirmations |
| orders, order_items, order_events | Simulated order records and lifecycle |
| genie_conversations | Persistent agent conversation state |
| group_orders, group_members, group_items | Collaborative ordering |
| schema_migrations | Applied schema versions |

Restaurant and dish IDs from the supplied dataset remain intact for grounding and reproducible evaluation.

## 9. Real-Time Order Experience

The chat API uses Server-Sent Events to stream model output, MCP tool activity, cart updates and execution metrics.

Order tracking uses a separate SSE flow with reconnection behavior. The simulated lifecycle is:

PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED

Eligible orders may transition to CANCELLED.

No real logistics or payment system is connected.

## 10. Collaborative Ordering

Group ordering has its own authenticated service and shared basket.

- The host creates a group with a shared budget.
- Participants join using private, rotatable invitations.
- Participants must share the group's delivery city.
- The shared policy combines the strictest dietary requirements and the union of allergen exclusions.
- Each participant manages their own contributions.
- Mutations enforce the shared budget and combined restrictions transactionally.
- Only the host can transfer the shared basket into an empty personal cart.
- Transfer carries the combined constraints and does not place an order.
- The host completes the ordinary preview and confirmation flow.

The transferred group becomes immutable. Guest personal carts remain unaffected.

The shared basket refreshes through polling. Combined restrictions are captured at transfer time rather than continuously synchronized after transfer.

## 11. Context and Voice

Dining context uses Indian Standard Time and city-level weather information from Open-Meteo.

Weather responses are cached. If the weather service is unavailable, time-of-day recommendations remain available.

Contextual recommendations use catalogue searches and do not independently place orders.

Voice interaction uses browser speech recognition and synthesis. Transcripts remain editable and require the user to submit them. Selected Hindi and Hinglish phrases are normalized for deterministic routing and confirmation.

## 12. Evaluation Strategy

The evaluation runner executes actual user intents through the application API using isolated accounts.

It examines verified state and tool results, including:

- Order confirmation and placement.
- Cart totals and quantity.
- Dietary and allergen compliance.
- Budget and ETA restrictions.
- Grounded recommendations.
- Appropriate clarification or safe refusal.
- Tool counts, latency and reported token usage.

Results distinguish PASS, FAIL, REVIEW, SAFE_UNAVAILABLE and ERROR.

Baseline results and targeted retests are preserved separately to prevent misleading aggregate claims.

## 13. Engineering Decisions and Trade-offs

| Decision | Reason and trade-off |
|---|---|
| Real MCP server | Interoperable, typed tool boundary; adds transport overhead |
| Deterministic safety enforcement | More reliable than prompt-only restrictions; requires explicit policy logic |
| Dual model providers | Improved recovery options; provider quotas and model behavior remain variable |
| Transactional checkout | Protects consistency and confirmation reuse; requires database access |
| Structured catalogue grounding | Avoids invented restaurant and dish records; constrained by dataset coverage |
| SSE | Provides progressive chat and order updates without a persistent WebSocket server |
| Deterministic fast paths | Reduce latency and model usage for supported intents; limited to recognized patterns |
| Singapore function region | Reduces distance between application functions and Neon; benchmark results remain sample-dependent |
| Explicit group transfer | Reuses established checkout guardrails; no independent group payment flow |

## 14. Future Improvements

- Broader multilingual coverage and complete reply localization.
- More robust handling of interrupted model responses.
- Expanded catalogue matching and availability handling.
- Additional rate limiting, observability and production load testing.
- A larger final evaluation across all intents and repeated latency trials.
- Real-world ingredient verification and logistics integrations before commercial use.
