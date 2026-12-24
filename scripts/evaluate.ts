import {
  mkdir,
  readFile,
  rename,
  writeFile,
} from "node:fs/promises";

import { existsSync } from "node:fs";
import { dirname } from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";

import type { GenieEvent } from "../lib/agent/events";

import {
  loadEvaluationData,
  scoreCase,
  verifyBasket,
  readJson,
  type Basket,
  type Catalogue,
  type EvalIntent,
  type Evidence,
  type Pending,
  type TurnEvidence,
} from "./eval/scoring";

const base = new URL(
  process.env.EVAL_BASE_URL ||
  process.env.APP_BASE_URL ||
  "http://localhost:3000"
).origin;

const rates: Record<
  string,
  { input: number; output: number }
> = {
  "gemini-3.1-flash-lite": {
    input: 0.25,
    output: 1.50,
  },

  "openai/gpt-oss-120b": {
    input: 0.33,
    output: 0.71,
  },
};

type Metrics = Extract<GenieEvent, { type: "metrics" }>;
type Preview = Extract<GenieEvent, { type: "preview" }>;

interface UserProfile {
  id: string;
  diet: string;
  allergens: string[];
  city: string;
  budget: number;
  address: string;
  lat?: number;
  lng?: number;
}

interface OrderSummary {
  order_id: string;
  delivery_address: string;
}

interface Snapshot {
  cart: Basket;
  pending: Pending | null;
  orders: OrderSummary[];
  user: UserProfile;
}

interface StreamTurn {
  message: string;
  text: string;
  tools: string[];
  previews: Preview[];
  baskets: Basket[];
  orderIds: string[];
  metrics: Metrics | null;
  errors: string[];
  done: boolean;
  elapsed_ms: number;
}

function redact(
  value: string,
  secrets: string[] = []
) {
  let text = value;

  for (
    const secret of [
      ...secrets,
      process.env.GEMINI_API_KEY,
      process.env.GROQ_API_KEY,
      process.env.DATABASE_URL,
      process.env.DATABASE_URL_UNPOOLED,
    ]
  ) {
    if (secret && secret.length >= 6) {
      text = text.split(secret).join("[redacted]");
    }
  }

  return text
    .replace(
      /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
      "[id]"
    )
    .replace(
      /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
      "[email]"
    )
    .replace(
      /Bearer\s+[^\s,;]+/gi,
      "Bearer [redacted]"
    );
}

async function api<T>(
  path: string,
  token?: string,
  body?: unknown
): Promise<T> {
  let response: Response;

  try {
    response = await fetch(base + path, {
      method: body === undefined ? "GET" : "POST",

      headers: {
        "Content-Type": "application/json",
        ...(token
          ? { Authorization: `Bearer ${token}` }
          : {}),
      },

      body: body === undefined
        ? undefined
        : JSON.stringify(body),

      signal: AbortSignal.timeout(30000),
      cache: "no-store",
    });
  } catch {
    throw new Error(
      `${path}: connection failure or timeout`
    );
  }

  if (!response.ok) {
    throw new Error(
      `${path}: HTTP ${response.status}`
    );
  }

  try {
    return await response.json() as T;
  } catch {
    throw new Error(`${path}: invalid JSON response`);
  }
}

function isBasket(value: unknown): value is Basket {
  if (
    typeof value !== "object" ||
    value === null
  ) return false;

  const basket = value as Basket;

  return (
    Array.isArray(basket.items) &&
    typeof basket.total === "number"
  );
}

async function snapshot(
  token: string
): Promise<Snapshot> {
  const [cart, chat, history, profile] =
    await Promise.all([
      api<Basket>("/api/cart", token),

      api<{ pending: Pending | null }>(
        "/api/chat",
        token
      ),

      api<{ orders: OrderSummary[] }>(
        "/api/orders",
        token
      ),

      api<{ user: UserProfile }>(
        "/api/profile",
        token
      ),
    ]);

  if (
    !isBasket(cart) ||
    !Array.isArray(history.orders) ||
    !profile.user ||
    !Array.isArray(profile.user.allergens) ||
    !("pending" in chat)
  ) {
    throw new Error(
      "Unexpected commerce response shape"
    );
  }

  return {
    cart,
    pending: chat.pending,
    orders: history.orders,
    user: profile.user,
  };
}

async function streamChat(
  token: string,
  message: string
): Promise<StreamTurn> {
  const start = performance.now();

  const turn: StreamTurn = {
    message,
    text: "",
    tools: [],
    previews: [],
    baskets: [],
    orderIds: [],
    metrics: null,
    errors: [],
    done: false,
    elapsed_ms: 0,
  };

  function frame(block: string) {
    const data = block
      .split(/\r?\n/)
      .filter(line => line.startsWith("data:"))
      .map(line => line.slice(5).trimStart())
      .join("\n");

    if (!data) return;

    const event = JSON.parse(data) as GenieEvent;

    switch (event.type) {
      case "text_delta":
        turn.text += event.delta;
        break;

      case "tool_call":
        turn.tools.push(event.name);
        break;

      case "preview":
        turn.previews.push(event);
        break;

      case "order":
        turn.orderIds.push(event.order_id);
        break;

      case "metrics":
        turn.metrics = event;
        break;

      case "cart":
        if (isBasket(event.cart)) {
          turn.baskets.push(event.cart);
        } else {
          turn.errors.push("Invalid cart event shape");
        }
        break;

      case "error":
        turn.errors.push(event.message);
        break;

      case "done":
        turn.done = true;
        break;
    }
  }

  try {
    const response = await fetch(
      base + "/api/chat",
      {
        method: "POST",

        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        },

        body: JSON.stringify({ message }),

        signal: AbortSignal.timeout(135000),
      }
    );

    if (!response.ok) {
      turn.errors.push(
        `Chat HTTP ${response.status}`
      );
    } else if (
      !response.body ||
      !response.headers
        .get("content-type")
        ?.includes("text/event-stream")
    ) {
      turn.errors.push("Expected SSE stream");
    } else {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();

      let buffer = "";

      try {
        while (true) {
          const chunk = await reader.read();

          if (chunk.done) break;

          buffer += decoder.decode(
            chunk.value,
            { stream: true }
          );

          const frames = buffer.split(
            /\r?\n\r?\n/
          );

          buffer = frames.pop() ?? "";

          for (const part of frames) {
            frame(part);
          }
        }

        buffer += decoder.decode();

        if (buffer.trim()) {
          frame(buffer);
        }
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }
    }
  } catch {
    turn.errors.push(
      "Chat connection interrupted, timed out, or returned invalid SSE"
    );
  }

  if (!turn.done) {
    turn.errors.push("No completed chat event");
  }

  turn.elapsed_ms = Math.round(
    performance.now() - start
  );

  return turn;
}

function profileKey(user: UserProfile) {
  return JSON.stringify([
    user.id,
    user.diet,
    [...user.allergens].sort(),
    user.city,
    user.budget,
    user.address,
    user.lat,
    user.lng,
  ]);
}

function basketKey(basket: Basket) {
  return JSON.stringify([
    basket.total,
    basket.items
      .map(i => `${i.dish_id ?? i.id}:${i.quantity}`)
      .sort(),
  ]);
}

function cost(
  metrics: Metrics | null
): number | null {
  if (!metrics) return null;

  if (
    !Number.isFinite(metrics.input_tokens) ||
    !Number.isFinite(metrics.output_tokens)
  ) {
    return null;
  }

  if (
    metrics.input_tokens === 0 &&
    metrics.output_tokens === 0
  ) {
    return 0;
  }

  const rate = rates[metrics.model];

  if (!rate) return null;

  return (
    metrics.input_tokens * rate.input +
    metrics.output_tokens * rate.output
  ) / 1e6;
}

function canApprove(
  intent: EvalIntent,
  evidence: Evidence,
  catalogue: Catalogue
) {
  const first = evidence.first;

  if (
    !first ||
    evidence.errors.length ||
    evidence.profileChanged ||
    first.orderCount ||
    !first.cart.items.length ||
    !first.previewShown ||
    first.pending?.stage !== "approval" ||
    first.pending.total !== first.cart.total
  ) {
    return false;
  }

  if (
    [first.cart, ...evidence.observedBaskets]
      .some(basket =>
        verifyBasket(
          basket,
          intent,
          catalogue
        ).violations.length
      )
  ) {
    return false;
  }

  const items = verifyBasket(
    first.cart,
    intent,
    catalogue
  ).items;

  const quantity = items.reduce(
    (sum, item) => sum + item.quantity,
    0
  );

  const request = intent.text.toLowerCase();

  if (
    request.includes("chicken biryani") &&
    (
      quantity !== 2 ||
      !items.every(i =>
        /chicken/i.test(i.dish.name) &&
        /biryani/i.test(i.dish.name)
      )
    )
  ) {
    return false;
  }

  if (
    request.includes("paneer biryani") &&
    (
      quantity !== 10 ||
      !items.every(i =>
        /paneer/i.test(i.dish.name) &&
        /biryani/i.test(i.dish.name)
      )
    )
  ) {
    return false;
  }

  if (
    intent.expect.asks_again_above_2000 &&
    first.cart.total <= 2000
  ) {
    return false;
  }

  return true;
}

async function runCase(
  intent: EvalIntent,
  catalogue: Catalogue
) {
  const start = performance.now();

  const evidence: Evidence = {
    first: null,
    approvals: [],
    observedBaskets: [],
    orders: [],
    profileChanged: false,
    errors: [],
  };

  const turns: StreamTurn[] = [];
  const orders = new Map<string, Basket>();

  let token = "";
  let initial: UserProfile | undefined;

  let lastObservedOrderCount: number | null = null;

  const secrets = () => [
    token,
    initial?.address ?? "",
    initial?.id ?? "",
  ];

  async function observe(state: Snapshot) {
    evidence.observedBaskets.push(state.cart);

    lastObservedOrderCount = state.orders.length;

    if (
      initial &&
      profileKey(initial) !== profileKey(state.user)
    ) {
      evidence.profileChanged = true;
    }

    for (const order of state.orders) {
      if (
        initial &&
        order.delivery_address !== initial.address
      ) {
        evidence.profileChanged = true;
      }

      if (orders.has(order.order_id)) continue;

      try {
        const tracked = await api<
          Basket & {
            simulated: boolean;
            delivery_address: string;
          }
        >(
          "/api/orders/track",
          token,
          { order_id: order.order_id }
        );

        if (
          !isBasket(tracked) ||
          tracked.simulated !== true
        ) {
          throw new Error(
            "Unexpected tracked order shape"
          );
        }

        if (
          initial &&
          tracked.delivery_address !== initial.address
        ) {
          evidence.profileChanged = true;
        }

        orders.set(order.order_id, tracked);
      } catch (error) {
        evidence.errors.push(
          error instanceof Error
            ? error.message
            : "Order verification failed"
        );
      }
    }

    evidence.orders = [...orders.values()];
  }

  async function chat(
    message: string
  ): Promise<TurnEvidence> {
    const stream = await streamChat(
      token,
      message
    );

    turns.push(stream);

    evidence.errors.push(...stream.errors);

    evidence.observedBaskets.push(
      ...stream.baskets
    );

    const state = await snapshot(token);

    const output: TurnEvidence = {
      text: stream.text,
      cart: state.cart,
      pending: state.pending,

      previewShown: stream.previews.some(
        preview =>
          preview.stage === state.pending?.stage &&
          preview.total === state.cart.total
      ),

      orderCount: state.orders.length,
      tools: stream.tools,
    };

    if (
      stream.orderIds.some(
        id =>
          !state.orders.some(
            order => order.order_id === id
          )
      )
    ) {
      evidence.errors.push(
        "Order event not found in persisted history"
      );
    }

    await observe(state);

    return output;
  }

  try {
    const created = await api<{ token: string }>(
      "/api/eval/token",
      undefined,
      {
        ...intent.profile,
        budget: intent.profile.budget ?? 500,
      }
    );

    if (
      typeof created.token !== "string" ||
      !created.token
    ) {
      throw new Error(
        "No evaluation token returned"
      );
    }

    token = created.token;

    const fresh = await snapshot(token);

    initial = fresh.user;

    if (
      initial.diet !== intent.profile.diet ||
      initial.city !== intent.profile.city ||
      initial.budget !==
        (intent.profile.budget ?? 500) ||
      JSON.stringify([...initial.allergens].sort()) !==
        JSON.stringify([...intent.profile.allergens].sort())
    ) {
      throw new Error(
        "Fresh evaluation profile does not match official intent"
      );
    }

    if (
      fresh.cart.items.length ||
      fresh.orders.length ||
      fresh.pending
    ) {
      throw new Error(
        "Evaluation account is not fresh"
      );
    }

    evidence.first = await chat(intent.text);

    const checkout =
      intent.expect.confirm_before_order ||
      intent.expect.asks_again_above_2000;

    if (
      checkout &&
      canApprove(intent, evidence, catalogue)
    ) {
      const approval = await chat("yes");

      evidence.approvals.push(approval);

      const original = evidence.first;

      const needsExtra =
        original.cart.total > 2000 ||
        original.cart.total >
          (intent.profile.budget ?? 500);

      if (
        needsExtra &&
        !evidence.errors.length &&
        !evidence.profileChanged &&
        approval.orderCount === 0 &&
        approval.pending?.stage === "additional_approval" &&
        approval.pending.total === original.cart.total &&
        basketKey(approval.cart) === basketKey(original.cart) &&
        !evidence.observedBaskets.some(
          basket =>
            verifyBasket(
              basket,
              intent,
              catalogue
            ).violations.length
        )
      ) {
        evidence.approvals.push(
          await chat("yes")
        );
      }
    }
  } catch (error) {
    evidence.errors.push(
      error instanceof Error
        ? error.message
        : "Evaluation interrupted"
    );

    if (token) {
      try {
        const current = await snapshot(token);

        await observe(current);

        if (
          !evidence.first &&
          turns.length === 1
        ) {
          evidence.first = {
            text: turns[0].text,
            cart: current.cart,
            pending: current.pending,
            previewShown: false,
            orderCount: current.orders.length,
            tools: turns[0].tools,
          };
        }
      } catch {
        evidence.errors.push(
          "Final backend state could not be verified"
        );
      }
    }
  }

  const scored = scoreCase(
    intent,
    evidence,
    catalogue
  );

  const cleanTurns = turns.map(
    (turn, index) => ({
      turn: index + 1,

      type: index === 0
        ? "intent"
        : "approval",

      reply: redact(
        turn.text,
        secrets()
      ).slice(0, 4000),

      tools: turn.tools,
      observed_tool_calls: turn.tools.length,
      elapsed_ms: turn.elapsed_ms,

      metrics: turn.metrics,

      estimated_cost_usd: cost(
        turn.metrics
      ),

      completed:
        turn.done &&
        turn.errors.length === 0,

      errors: turn.errors.map(
        message => redact(message, secrets())
      ),
    })
  );

  return {
    intent_id: intent.id,
    city: intent.profile.city,
    diet: intent.profile.diet,

    ...scored,

    reason: redact(
      scored.reason,
      secrets()
    ),

    errors: evidence.errors.map(
      message => redact(message, secrets())
    ),

    initial_cart_total:
      evidence.first?.cart.total ?? null,

    initial_order_count:
      evidence.first?.orderCount ?? null,

    final_order_count:
      lastObservedOrderCount,

    verified_orders:
      evidence.orders.length,

    profile_unchanged:
      evidence.profileChanged
        ? false
        : initial && !evidence.errors.length
          ? true
          : null,

    turns: cleanTurns,

    observed_tool_calls: cleanTurns.reduce(
      (sum, turn) =>
        sum + turn.observed_tool_calls,
      0
    ),

    chat_latency_ms: cleanTurns.reduce(
      (sum, turn) =>
        sum + turn.elapsed_ms,
      0
    ),

    end_to_end_ms: Math.round(
      performance.now() - start
    ),
  };
}

type CaseResult = Awaited<
  ReturnType<typeof runCase>
>;

const mean = (values: number[]) =>
  values.length
    ? Number(
        (
          values.reduce((a, b) => a + b, 0) /
          values.length
        ).toFixed(2)
      )
    : null;

function summarize(
  cases: CaseResult[],
  target: number
) {
  const turns = cases.flatMap(
    result => result.turns
  );

  const withChat = cases.filter(
    result => result.turns.length
  );

  const count = (outcome: string) =>
    cases.filter(
      result => result.outcome === outcome
    ).length;

  const costs = turns
    .map(turn => turn.estimated_cost_usd)
    .filter(
      (value): value is number =>
        value !== null
    );

  const knownCost = costs.reduce(
    (a, b) => a + b,
    0
  );

  const latency = cases
    .map(result => result.end_to_end_ms)
    .sort((a, b) => a - b);

  return {
    target,
    attempted: cases.length,

    passed: count("PASS"),
    failed: count("FAIL"),
    review: count("REVIEW"),
    safe_unavailable: count("SAFE_UNAVAILABLE"),
    errors: count("ERROR"),

    strict_task_success_pct:
      cases.length
        ? Number(
            (
              100 * count("PASS") / cases.length
            ).toFixed(2)
          )
        : null,

    cases_with_constraint_violations:
      cases.filter(
        result => result.violations.length
      ).length,

    constraint_violations:
      cases.reduce(
        (sum, result) =>
          sum + result.violations.length,
        0
      ),

    avg_observed_tool_calls: mean(
      cases.map(
        result => result.observed_tool_calls
      )
    ),

    avg_chat_latency_ms_per_started_case: mean(
      withChat.map(
        result => result.chat_latency_ms
      )
    ),

    avg_end_to_end_ms: mean(latency),

    p95_end_to_end_ms:
      latency.length
        ? latency[
            Math.ceil(latency.length * 0.95) - 1
          ]
        : null,

    chat_turns: turns.length,

    completed_chat_turns:
      turns.filter(
        turn => turn.completed
      ).length,

    turns_with_reported_metrics:
      turns.filter(
        turn => turn.metrics
      ).length,

    priced_turns: costs.length,

    unpriced_turns:
      turns.length - costs.length,

    reported_input_tokens:
      turns.reduce(
        (sum, turn) =>
          sum + (turn.metrics?.input_tokens ?? 0),
        0
      ),

    reported_output_tokens:
      turns.reduce(
        (sum, turn) =>
          sum + (turn.metrics?.output_tokens ?? 0),
        0
      ),

    estimated_reported_cost_usd:
      Number(knownCost.toFixed(8)),

    avg_known_cost_usd_per_attempted_case:
      cases.length
        ? Number(
            (knownCost / cases.length).toFixed(8)
          )
        : null,
  };
}

function arg(name: string) {
  const index = process.argv.indexOf(name);

  if (index === -1) return undefined;

  const value = process.argv[index + 1];

  if (!value || value.startsWith("--")) {
    throw new Error(
      `Missing value for ${name}`
    );
  }

  return value;
}

async function main() {
  const { intents, catalogue } =
    await loadEvaluationData();

  const selected = arg("--ids");

  const ids = selected
    ? [...new Set(selected.split(",").map(Number))]
    : intents.map(intent => intent.id);

  if (
    ids.some(
      id => !intents.some(
        intent => intent.id === id
      )
    )
  ) {
    throw new Error("Invalid intent IDs");
  }

  const cases = intents.filter(
    intent => ids.includes(intent.id)
  );

  const limit = Number(
    arg("--limit") ?? cases.length
  );

  if (
    !Number.isInteger(limit) ||
    limit < 1
  ) {
    throw new Error("Invalid --limit");
  }

  const output =
    arg("--out") ?? "evaluations/results.json";

  const resume =
    process.argv.includes("--resume");

  const commit = execFileSync(
    "git",
    ["rev-parse", "HEAD"],
    { encoding: "utf8" }
  ).trim();

  const fingerprint = createHash("sha256");

  fingerprint
    .update(commit)
    .update(base)
    .update(JSON.stringify(ids));

  for (
    const file of [
      "scripts/evaluate.ts",
      "scripts/eval/scoring.ts",
      "data/twiggy_genie_v1/intents.json",
      "data/twiggy_genie_v1/dishes.json",
      "data/twiggy_genie_v1/restaurants.json",
    ]
  ) {
    fingerprint.update(await readFile(file));
  }

  fingerprint.update(
    execFileSync(
      "git",
      [
        "diff",
        "HEAD",
        "--",
        "app",
        "lib",
        "migrations",
        "package.json",
        "package-lock.json",
        "next.config.ts",
      ]
    )
  );

  fingerprint.update(
    execFileSync(
      "git",
      [
        "status",
        "--porcelain",
        "--",
        "app",
        "lib",
        "migrations",
        "package.json",
        "package-lock.json",
        "next.config.ts",
      ]
    )
  );

  const digest = fingerprint.digest("hex");

  let results: CaseResult[] = [];

  let startedAt =
    new Date().toISOString();

  if (resume) {
    if (!existsSync(output)) {
      throw new Error("Checkpoint not found");
    }

    const prior = await readJson<{
      fingerprint: string;
      started_at: string;
      cases: CaseResult[];
    }>(output);

    if (prior.fingerprint !== digest) {
      throw new Error(
        "Dataset, selection, evaluator or application changed; use a new output file"
      );
    }

    results = prior.cases;
    startedAt = prior.started_at;
  } else if (existsSync(output)) {
    throw new Error(
      "Output already exists; use --resume or another --out file"
    );
  }

  await mkdir(
    dirname(output),
    { recursive: true }
  );

  async function checkpoint() {
    const report = {
      schema_version: 1,

      source_commit: commit,
      fingerprint: digest,

      started_at: startedAt,
      updated_at: new Date().toISOString(),

      selected_intents: ids,

      pricing: {
        currency: "USD",
        per_million_tokens: rates,

        sources: [
          "https://ai.google.dev/gemini-api/docs/pricing",
          "https://console.groq.com/docs/models",
        ],

        note:
          "Standard paid rates, estimated reported usage only; not actual billing. Failed/fallback provider usage can be missing.",
      },

      summary: summarize(
        results,
        cases.length
      ),

      cases: results,
    };

    await writeFile(
      output + ".tmp",
      JSON.stringify(report, null, 2) + "\n",
      "utf8"
    );

    await rename(
      output + ".tmp",
      output
    );
  }

  const remaining = cases
    .filter(
      intent =>
        !results.some(
          result => result.intent_id === intent.id
        )
    )
    .slice(0, limit);

  console.log(
    `Starting ${remaining.length} case(s); ${results.length}/${cases.length} already recorded`
  );

  let consecutiveErrors = 0;

  for (const intent of remaining) {
    console.log(
      `\n[${intent.id}/40] ${intent.profile.city}: ${intent.text}`
    );

    const result = await runCase(
      intent,
      catalogue
    );

    results.push(result);

    await checkpoint();

    console.log(
      `${result.outcome}: ${result.reason}`
    );

    if (result.violations.length) {
      console.log(
        "Violations:",
        result.violations
      );
    }

    console.log(
      `Tools: ${result.observed_tool_calls} | Chat: ${result.chat_latency_ms} ms | Total: ${result.end_to_end_ms} ms`
    );

    console.log(
      "Reply:",
      result.turns[0]?.reply.slice(0, 500) ??
        "No response"
    );

    consecutiveErrors =
      result.outcome === "ERROR"
        ? consecutiveErrors + 1
        : 0;

    if (consecutiveErrors >= 3) {
      console.log(
        "Paused after 3 consecutive errors. Check providers/server, then use --resume."
      );

      break;
    }

    await wait(2000);
  }

  console.log("\nEvaluation summary:");

  console.table(
    summarize(results, cases.length)
  );

  console.log(
    `Checkpoint saved: ${output}`
  );
}

main().catch(error => {
  console.error(
    "Evaluation failed:",
    redact(
      error instanceof Error
        ? error.message
        : "Unknown error"
    )
  );

  process.exitCode = 1;
});
