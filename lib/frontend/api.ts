import type { GenieEvent } from "@/lib/agent/events";

export class FrontendApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function getDemoToken() {
  if (typeof window === "undefined") return null;
  return sessionStorage.getItem("twiggy_demo_token");
}

export function setDemoToken(token: string | null) {
  if (token) {
    sessionStorage.setItem("twiggy_demo_token", token);
  } else {
    sessionStorage.removeItem("twiggy_demo_token");
  }
}

function requestHeaders(init?: HeadersInit) {
  const headers = new Headers(init);
  const token = getDemoToken();

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  return headers;
}

async function responseError(response: Response) {
  const body = await response.json().catch(() => null);

  const message =
    body?.error?.message ??
    body?.message ??
    (typeof body?.error === "string" ? body.error : null);

  return new FrontendApiError(
    response.status,
    typeof message === "string"
      ? message
      : `Request failed (${response.status})`,
  );
}

export async function api<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = requestHeaders(init.headers);

  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(path, {
    ...init,
    headers,
    credentials: "same-origin",
    cache: "no-store",
  });

  if (!response.ok) {
    throw await responseError(response);
  }

  return response.json() as Promise<T>;
}

export async function streamGenie(
  message: string,
  onEvent: (event: GenieEvent) => void,
  signal?: AbortSignal,
) {
  const headers = requestHeaders({
    "Content-Type": "application/json",
    Accept: "text/event-stream",
  });

  const response = await fetch("/api/chat", {
    method: "POST",
    headers,
    credentials: "same-origin",
    signal,
    body: JSON.stringify({ message }),
  });

  if (!response.ok) {
    throw await responseError(response);
  }

  if (!response.body) {
    throw new Error("The response stream is unavailable.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();

  let buffer = "";
  let completed = false;

  function processFrame(frame: string) {
    const data = frame
      .split(/\r?\n/)
      .filter(line => line.startsWith("data:"))
      .map(line => line.slice(5).trim())
      .join("\n");

    if (!data) return;

    const event = JSON.parse(data) as GenieEvent;

    if (event.type === "done") completed = true;

    onEvent(event);
  }

  try {
    while (true) {
      const result = await reader.read();

      if (result.done) break;

      buffer += decoder.decode(result.value, { stream: true });

      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop() ?? "";

      for (const frame of frames) {
        processFrame(frame);
      }
    }

    buffer += decoder.decode();

    if (buffer.trim()) processFrame(buffer);

    if (!completed) {
      throw new Error(
        "Connection interrupted. Check your cart and orders before retrying.",
      );
    }
  } finally {
    reader.releaseLock();
  }
}

export async function streamOrder(
  orderId: string,
  onOrder: (order: import("./types").TrackedOrder) => void,
  signal: AbortSignal,
): Promise<boolean> {
  const response = await fetch(
    `/api/orders/stream?order_id=${encodeURIComponent(orderId)}`,
    {
      method: "GET",
      headers: requestHeaders({
        Accept: "text/event-stream",
      }),
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.any([
        signal,
        AbortSignal.timeout(55000),
      ]),
    },
  );

  if (!response.ok) {
    throw await responseError(response);
  }

  if (!response.body) {
    throw new Error("Order tracking stream is unavailable.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();

  let buffer = "";
  let terminal = false;
  let ended = false;

  function processFrame(frame: string) {
    const data = frame
      .split(/\r?\n/)
      .filter(line => line.startsWith("data:"))
      .map(line => line.slice(5).trim())
      .join("\n");

    if (!data) return;

    const event = JSON.parse(data);

    if (event.type === "order") {
      onOrder(event.order);
    } else if (event.type === "end") {
      terminal = Boolean(event.terminal);
      ended = true;
    } else if (event.type === "error") {
      throw new Error(event.message);
    }
  }

  try {
    while (true) {
      const result = await reader.read();

      if (result.done) break;

      buffer += decoder.decode(result.value, { stream: true });

      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop() ?? "";

      for (const frame of frames) {
        processFrame(frame);
      }
    }

    buffer += decoder.decode();

    if (buffer.trim()) processFrame(buffer);

    if (!ended && !signal.aborted) {
      throw new Error("Order tracking connection interrupted.");
    }

    return terminal;
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
