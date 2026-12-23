import { requireUser } from "@/lib/auth/session";
import { trackOrder } from "@/lib/commerce/orders";
import { orderIdSchema } from "@/lib/schemas/commerce";
import { handle } from "@/lib/utils/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type TrackedOrder = Awaited<ReturnType<typeof trackOrder>>;

function publicTracking(order: TrackedOrder) {
  return {
    order_id: order.order_id,
    status: order.status,
    total: order.total,
    delivery_eta_minutes: order.delivery_eta_minutes,
    placed_at: order.placed_at,
    cancelled_at: order.cancelled_at,
    items: order.items,
    events: order.events,
    simulated: true,
  };
}

function isTerminal(status: string) {
  return status === "DELIVERED" || status === "CANCELLED";
}

function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>(resolve => {
    if (signal.aborted) {
      resolve();
      return;
    }

    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    };

    const timer = setTimeout(finish, ms);

    signal.addEventListener("abort", finish, { once: true });

    if (signal.aborted) finish();
  });
}

export function GET(request: Request) {
  return handle(async () => {
    const user = await requireUser(request);

    const { order_id } = orderIdSchema.parse({
      order_id: new URL(request.url).searchParams.get("order_id"),
    });

    // Authorize access before beginning an HTTP stream.
    const initial = await trackOrder(user.id, order_id);

    const encoder = new TextEncoder();
    const cancellation = new AbortController();

    const signal = AbortSignal.any([
      request.signal,
      cancellation.signal,
    ]);

    let closed = false;

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        function write(value: string) {
          if (closed || signal.aborted) return;

          try {
            controller.enqueue(encoder.encode(value));
          } catch {
            closed = true;
            cancellation.abort();
          }
        }

        function send(event: Record<string, unknown>) {
          write(`data: ${JSON.stringify(event)}\n\n`);
        }

        void (async () => {
          try {
            let current = initial;

            send({
              type: "order",
              order: publicTracking(current),
            });

            const deadline = Date.now() + 40000;

            while (
              !signal.aborted &&
              !isTerminal(current.status) &&
              Date.now() < deadline
            ) {
              await delay(
                Math.min(5000, Math.max(0, deadline - Date.now())),
                signal,
              );

              if (signal.aborted || Date.now() >= deadline) {
                break;
              }

              const next = await trackOrder(user.id, order_id);

              if (next.status !== current.status) {
                send({
                  type: "order",
                  order: publicTracking(next),
                });
              } else {
                write(": keep-alive\n\n");
              }

              current = next;
            }

            send({
              type: "end",
              terminal: isTerminal(current.status),
            });
          } catch {
            send({
              type: "error",
              message: "Tracking was interrupted. Please reconnect.",
            });
          } finally {
            if (!closed) {
              closed = true;

              try {
                controller.close();
              } catch {
                // The browser may already have disconnected.
              }
            }
          }
        })();
      },

      cancel() {
        closed = true;
        cancellation.abort();
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-store, no-transform",
        "X-Accel-Buffering": "no",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}
