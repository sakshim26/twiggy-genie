export type GenieEvent =
  | {
      type: "status";
      message: string;
    }
  | {
      type: "text_delta";
      delta: string;
    }
  | {
      type: "tool_call";
      id: string;
      name: string;
      args: Record<string, unknown>;
    }
  | {
      type: "tool_result";
      id: string;
      name: string;
      ok: boolean;
      duration_ms: number;
      summary: string;
    }
  | {
      type: "cart";
      cart: unknown;
    }
  | {
      type: "preview";
      total: number;
      stage: "approval" | "additional_approval";
      requires_budget_confirmation: boolean;
      requires_high_value_confirmation: boolean;
    }
  | {
      type: "order";
      order_id: string;
      status: string;
    }
  | {
      type: "metrics";
      provider: string;
      model: string;
      input_tokens: number;
      output_tokens: number;
      tool_calls: number;
      latency_ms: number;
    }
  | {
      type: "error";
      message: string;
    }
  | {
      type: "done";
    };

export type EmitEvent = (event: GenieEvent) => void;
