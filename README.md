# Twiggy Genie

An intelligent, safety-aware food ordering assistant powered by the Model Context Protocol (MCP).

Built for the India AI Open — AI Engineer Build.

## Live Demo

**[Launch Twiggy Genie](https://twiggy-genie-sakshi-m.vercel.app)**

Select **Try Genie instantly** to explore the application without registration.

All orders, delivery estimates and delivery tracking are simulated. No real payments or deliveries take place.

## Overview

Twiggy Genie transforms natural-language food requests into personalized, catalogue-grounded recommendations and simulated orders.

Unlike a conventional chatbot, Genie connects to an authenticated MCP server to discover restaurants, retrieve menus, manage carts, validate constraints, prepare orders and track their status.

The language model interprets user intent, while deterministic backend logic enforces dietary restrictions, allergens, spending limits and explicit order confirmation.

## Key Features

### Intelligent Ordering

- Natural-language discovery across six Indian cities.
- Personalized recommendations based on dietary preferences, allergens, spice levels, budget and estimated delivery time.
- Multi-turn conversations, cart modifications and order previews.
- Gemini primary model with Groq fallback.
- Grounded recommendations using actual catalogue records.

### Safety and Reliability

- Server-side dietary and allergen enforcement.
- Hard spending-limit and delivery-time validation.
- Mandatory explicit confirmation before placing an order.
- Additional confirmation for orders exceeding the default budget or INR 2,000.
- Expiring, single-use, user-bound order confirmations.
- Transactional checkout and protection against confirmation replay.
- Untrusted restaurant descriptions excluded from MCP recommendation payloads.
- Deterministic routing for supported allergy, discovery and checkout requests.
- Verified cart recovery after interrupted model responses.

### User Experience

- Secure account creation, sign-in and isolated demo accounts.
- Persistent dietary preferences and conversation history.
- Preference memory and reorder suggestions.
- Streaming chat and visible MCP tool activity.
- Simulated order tracking using Server-Sent Events (SSE).
- Order history and eligible order cancellation.

### Additional Features

- **Voice ordering:** English (India) and Hindi speech recognition, editable transcripts and spoken replies.
- **Multilingual interactions:** Hindi and Hinglish discovery, constraint extraction, quantity updates and explicit confirmation for supported phrases.
- **Context-aware recommendations:** Time-of-day and city-level weather using Open-Meteo, with caching and a weather-independent fallback.
- **Collaborative group ordering:** Private invitations, shared restrictions, shared budgets, independent participant contributions and host-controlled checkout.

## Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | Next.js 16, React 19, TypeScript, Tailwind CSS |
| Backend | Next.js Route Handlers, Node.js, Zod |
| Agent | Vercel AI SDK, Google Gemini, Groq |
| Tool protocol | Official Model Context Protocol SDK, Streamable HTTP |
| Database | Neon PostgreSQL |
| Real-time updates | Server-Sent Events |
| Voice | Web Speech API |
| Weather | Open-Meteo |
| Deployment | Vercel, Singapore region (sin1) |
| Evaluation | TypeScript integration tests and reproducible evaluation runner |

## Architecture

The frontend communicates with authenticated application APIs. Genie uses an authenticated MCP client to access food-ordering tools. Shared backend services validate catalogue data, enforce safety policies and perform transactional database operations.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the system design, confirmation flow, database structure and reliability decisions.

## MCP Server

Endpoint: `https://twiggy-genie-sakshi-m.vercel.app/mcp`

Transport: Streamable HTTP

Authentication: Bearer session token

| Tool | Purpose |
|---|---|
| search_restaurants | Discover eligible restaurants and dishes |
| get_menu | Retrieve a restaurant's menu |
| add_to_cart | Add, update, remove or replace cart items |
| view_cart | Retrieve the verified cart and constraints |
| preview_order | Validate the cart and prepare confirmation |
| place_order | Place a confirmed simulated order |
| track_order | Retrieve order status and event history |
| cancel_order | Cancel an eligible simulated order |

The agent does not give the language model unrestricted access to order placement. Its application-controlled confirmation flow decides when placement is allowed.

## Dataset

The official Twiggy Genie dataset contains:

- 120 restaurants.
- 3,000 dishes.
- 40 evaluation intents.
- Six cities: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai and Pune.

Original restaurant and dish identifiers are preserved.

The raw dataset is excluded from Git. See [data/README.md](data/README.md) for the official download and extraction instructions.

## Local Setup

### Prerequisites

- Node.js 24 recommended (development tested on Node.js 24).
- npm.
- A PostgreSQL database, such as Neon.
- At least one configured supported model provider.
- The official Twiggy Genie dataset.

### 1. Clone and install

```powershell
git clone https://github.com/sakshim26/twiggy-genie.git
cd twiggy-genie
npm.cmd ci
Copy-Item .env.example .env.local
```

### 2. Configure environment variables

Edit `.env.local` privately.

| Variable | Purpose |
|---|---|
| DATABASE_URL | PostgreSQL connection string; pooled connection recommended |
| DATABASE_URL_UNPOOLED | Direct database connection for migrations, where available |
| GEMINI_API_KEY | Google Gemini API key |
| GEMINI_MODEL | Gemini model identifier |
| GROQ_API_KEY | Groq API key |
| GROQ_MODEL | Groq model identifier |
| APP_BASE_URL | Application origin; http://localhost:3000 locally |

Tested model identifiers:

- Gemini: `gemini-3.1-flash-lite`
- Groq: `openai/gpt-oss-120b`

Configure both providers to exercise fallback behavior. Model availability and provider quotas can change.

Never commit `.env.local` or expose database credentials, API keys or session tokens.

### 3. Prepare the database

Download the official dataset using the link in [data/README.md](data/README.md).

Extract it into `data/twiggy_genie_v1/` so that `restaurants.json`, `dishes.json` and `intents.json` are directly inside that directory.

Run:

```powershell
node --env-file=.env.local --import tsx scripts/migrate.ts
node --env-file=.env.local --import tsx scripts/seed.ts
```

### 4. Start the application

```powershell
npm.cmd run dev
```

Open `http://localhost:3000`.

### 5. Verify the build

```powershell
npx.cmd tsc --noEmit
npm.cmd run build
```

## Testing and Evaluation

Run integration tests against a running development instance and a test database. These tests create isolated evaluation accounts and simulated orders.

```powershell
node --env-file=.env.local --import tsx scripts/test-mcp.ts
node --env-file=.env.local --import tsx scripts/test-agent.ts
node --env-file=.env.local --import tsx scripts/test-order-experience.ts
node --env-file=.env.local --import tsx scripts/test-groups.ts
```

Deterministic regression checks:

```powershell
node --import tsx scripts/test-direct-allergy.ts
node --import tsx scripts/test-eval-scoring.ts
node --import tsx scripts/test-hinglish.ts
node --import tsx scripts/test-dining-context.ts
node --import tsx scripts/test-weather-fallback.ts
```

### Reproducible Evaluation

The evaluation runner executes official intents through the actual streaming chat API using fresh evaluation accounts. It inspects verified backend state, order confirmation, recommendations and constraint compliance.

Run all 40 official intents:

```powershell
node --env-file=.env.local --import tsx scripts/evaluate.ts --out evaluations/new-full-run.json
```

Run selected cases against the public deployment:

```powershell
$env:EVAL_BASE_URL = "https://twiggy-genie-sakshi-m.vercel.app"
node --env-file=.env.local --import tsx scripts/evaluate.ts --ids 1,3,16 --out evaluations/new-production-run.json
Remove-Item Env:EVAL_BASE_URL
```

Use a new output filename for each independent run to preserve historical evidence.

### Evaluation Results

| Evaluation | Attempted | Pass | Fail | Review | Safe unavailable | Error | Strict success |
|---|---:|---:|---:|---:|---:|---:|---:|
| Full baseline | 40 | 25 | 0 | 6 | 3 | 6 | 62.5% |
| Optimized targeted run | 15 | 9 | 2 | 0 | 1 | 3 | 60.0% |
| Optimized retest | 6 | 4 | 0 | 0 | 2 | 0 | 66.7% |
| Production smoke | 3 | 3 | 0 | 0 | 0 | 0 | 100% |
| Singapore production smoke | 3 | 3 | 0 | 0 | 0 | 0 | 100% |
| Final full local evaluation | 40 | 30 | 1 | 3 | 4 | 2 | 75.0% |

Strict success is calculated as PASS divided by attempted cases. Safe refusals can pass when the intent requires refusal; unavailable eligible dishes are classified separately. The selected retests must not be interpreted as full-dataset accuracy.

The targeted run attempted 15 of 16 selected cases before infrastructure errors interrupted execution.

No constraint violations were observed in these recorded runs. This does not establish that violations are impossible.

Detailed machine-readable reports are available in [evaluations/](evaluations/).

### Final Full-Dataset Evaluation

The final local evaluation attempted all 40 official intents.

| Metric | Full baseline | Final full evaluation |
|---|---:|---:|
| Strict task success | 62.5% | 75.0% |
| Passed cases | 25 | 30 |
| Constraint violations | 0 | 0 |
| Execution errors | 6 | 2 |
| Average tool calls | 2.10 | 2.25 |
| Average chat latency | 23.85 s | 13.79 s |
| Average end-to-end latency | 26.91 s | 17.09 s |
| P95 end-to-end latency | 108.55 s | 43.15 s |
| Estimated reported model cost | $0.066110 | $0.061272 |

The final full evaluation improved strict task success by 12.5 percentage points and reduced average end-to-end latency by approximately 36.5%.

Remaining limitations included one clarification-format failure, four unavailable catalogue cases, three cases without verifiable recommendations and two execution errors.

Report: [Final full local evaluation](evaluations/final-local.json)

### Production Performance Optimization

The Vercel function region was moved to Singapore to match the Neon database region.

The same three production evaluation cases were executed before and after the change:

| Metric | Original deployment | Singapore deployment |
|---|---:|---:|
| Cases passed | 3/3 | 3/3 |
| Constraint violations | 0 | 0 |
| Average chat latency | 30.84 s | 4.12 s |
| Average end-to-end latency | 48.28 s | 6.52 s |
| P95 end-to-end latency | 93.75 s | 14.34 s |
| Average observed tool calls | 2.67 | 2.33 |
| Estimated reported model cost | $0.005899 | $0.002158 |

Observed average end-to-end latency decreased by approximately 86.5%.

These results describe only three selected cases. Provider variability, cold starts and the small sample size limit broader conclusions. Cost figures estimate reported model usage, not total hosting costs or actual billed charges.

Reports:

- [Original production smoke](evaluations/deployed-smoke.json)
- [Singapore production smoke](evaluations/deployed-singapore.json)

## Production Deployment

The application is deployed on Vercel with Neon PostgreSQL.

Production environment variables include the database connection, model credentials, model identifiers and the HTTPS application origin.

The application origin must match the deployed domain so the agent can connect to its MCP server correctly.

Health endpoint: [API health](https://twiggy-genie-sakshi-m.vercel.app/api/health)

## Known Limitations

- The catalogue is synthetic, and some requested dishes or restaurants may not exist.
- Allergy filtering relies on supplied catalogue metadata; real-world cross-contamination cannot be verified.
- Delivery times and order progress are simulated.
- Model interruptions, provider availability and quota limits can affect response completion.
- Voice support depends on browser compatibility and available speech services.
- Hindi and Hinglish interactions are supported for selected flows, not complete interface localization.
- Group checkout is controlled by the host, without split payments or shared delivery tracking.
- Group dietary and allergen restrictions are carried into the host cart at transfer time.
- This is an evaluated prototype, not a load-tested commercial ordering service.

## Further Documentation

- [System architecture](ARCHITECTURE.md)
- [AI usage disclosure](AI_USAGE.md)
- [Development and debug log](DEBUG_LOG.md)
- [Official dataset setup](data/README.md)

## Author

Sakshi Mishra — India AI Open, AI Engineer Build.


## Deterministic Discovery Optimization

A targeted evaluation of 15 official intents compared the previous agent
against deterministic English food discovery and clarification routing.

| Metric | Previous | Optimized |
| --- | ---: | ---: |
| Strict task success | 60% | 86.67% |
| Passed | 9 | 13 |
| Failed | 1 | 0 |
| Review | 3 | 0 |
| Errors | 2 | 0 |
| Safely unavailable | 0 | 2 |

The optimized run recorded zero constraint violations, zero LLM tokens,
zero reported LLM cost, 2.90 seconds average chat latency, and
5.82 seconds average end-to-end latency.

These results apply to the selected 15 intents, not the complete
40-intent evaluation.

Evidence: evaluations/polish-targeted.json


## Explore Restaurants

An optional manual discovery interface complements the default Genie chat.

- Browse eligible restaurants in the current delivery city.
- Search by restaurant, dish or cuisine.
- Filter by maximum dish price and sort by price, rating or delivery ETA.
- Browse menus with dietary and allergen information.
- Add dishes directly to the existing validated cart.
- Preserve active cart restrictions and mandatory order confirmation.

This feature reuses the authenticated Commerce APIs and requires no
additional LLM calls.


## Latest Full Evaluation - December 26

The full 40-intent evaluation at commit 2c14eed produced:

| Metric | Result |
| --- | ---: |
| Attempted | 40 |
| Passed | 34 |
| Safely unavailable | 6 |
| Failed | 0 |
| Review | 0 |
| Runtime errors | 0 |
| Strict task success | 85% |
| Observed constraint violations | 0 |
| Average chat latency | 8.18 s |
| Average end-to-end latency | 11.23 s |
| P95 end-to-end latency | 36.22 s |
| Estimated reported LLM cost | $0.03141906 |

Compared with the original 40-intent baseline:
- Strict task success improved from 62.5% to 85%.
- Average end-to-end latency decreased by approximately 58%.
- Estimated reported LLM cost decreased by approximately 52.5%.

Evidence: evaluations/submission-final.json

### Subsequent cuisine allergy safety improvement

Manual review identified undesirable LLM wording in an otherwise
passing allergy refusal. Deterministic cuisine discovery was extended
to preserve explicit allergen restrictions.

All five affected official intents passed a subsequent targeted retest,
with zero constraint violations, zero LLM tokens, and zero reported
LLM cost.

Evidence: evaluations/cuisine-safety-retest.json

The 85% result represents the complete pre-patch evaluation. The
subsequent safety improvement was validated separately through
focused regression tests and the five-intent retest.

