"use client";

import { useEffect, useRef, useState } from "react";
import {
  Sparkles,
  Send,
  Search,
  Clock3,
  Flame,
  Wallet,
  ChevronDown,
  CheckCircle2,
  LoaderCircle,
  AlertCircle,
} from "lucide-react";

import type { User, ChatMessage, OrderPreference } from "@/lib/frontend/types";
import LiveOrderCard from "./LiveOrderCard";
import VoiceControls from "./VoiceControls";
import ContextSuggestions from "./ContextSuggestions";

export interface ToolTrace {
  id: string;
  name: string;
  args?: Record<string, unknown>;
  ok?: boolean;
  duration_ms?: number;
  summary?: string;
}

export interface TurnMetrics {
  provider: string;
  model: string;
  input_tokens: number;
  output_tokens: number;
  tool_calls: number;
  latency_ms: number;
}

export interface DisplayMessage extends ChatMessage {
  id: string;
  tools?: ToolTrace[];
  metrics?: TurnMetrics;
}

interface Props {
  user: User;
  messages: DisplayMessage[];
  busy: boolean;
  status: string;
  onSend: (message: string) => void;
  disabled: boolean;
  lastOrderId: string | null;
  usual: OrderPreference | null;
  onOpenOrders: () => void;
}

function MessageText({ content }: { content: string }) {
  return (
    <div className="message-text">
      {content.split(/(\*\*[^*\n]+\*\*)/g).map((part, index) =>
        part.startsWith("**") && part.endsWith("**")
          ? <strong key={index}>{part.slice(2, -2)}</strong>
          : <span key={index}>{part}</span>,
      )}
    </div>
  );
}

function ToolTimeline({ tools }: { tools: ToolTrace[] }) {
  return (
    <details className="tool-timeline" open>
      <summary>
        <span className="timeline-heading">
          <Sparkles size={14} />
          Tool activity ({tools.length})
        </span>
        <ChevronDown size={15} />
      </summary>

      <div className="tool-list">
        {tools.map(tool => (
          <details key={tool.id} className="tool-entry">
            <summary>
              {tool.ok === undefined ? (
                <LoaderCircle className="spin" size={15} />
              ) : tool.ok ? (
                <CheckCircle2 className="tool-success" size={15} />
              ) : (
                <AlertCircle className="tool-warning" size={15} />
              )}

              <code>{tool.name}</code>

              {tool.duration_ms !== undefined && (
                <span className="tool-duration">
                  {(tool.duration_ms / 1000).toFixed(2)}s
                </span>
              )}

              <ChevronDown size={12} />
            </summary>

            {tool.summary && <p>{tool.summary}</p>}

            {tool.args && (
              <pre>{JSON.stringify(tool.args, null, 2)}</pre>
            )}
          </details>
        ))}
      </div>
    </details>
  );
}

export default function ChatPanel({
  user,
  messages,
  busy,
  status,
  onSend,
  disabled,
  lastOrderId,
  usual,
  onOpenOrders,
}: Props) {
  const [input, setInput] = useState("");
  const [voiceRecording, setVoiceRecording] = useState(false);

  const latestReply =
    messages.slice().reverse().find(
      message =>
        message.role === "assistant" &&
        Boolean(message.content)
    )?.content || "";
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, status]);

  function submit() {
    const message = input.trim();
    if (!message || busy || disabled || voiceRecording) return;
    setInput("");
    onSend(message);
  }

  const prompts = [
    {
      icon: <Flame size={19} />,
      label: "Spicy cravings",
      description: "Something full of flavour",
      message: "Find me something spicy that fits my dietary preferences.",
    },
    {
      icon: <Wallet size={19} />,
      label: "Under INR 300",
      description: "A meal within my budget",
      message: "Order something delicious under INR 300 that fits my profile.",
    },
    {
      icon: <Clock3 size={19} />,
      label: "Quick delivery",
      description: "Ready within 30 minutes",
      message: "Find dishes that arrive within 30 minutes and match my profile.",
    },
    {
      icon: <Search size={19} />,
      label: "Discover favourites",
      description: "Explore highly rated dishes",
      message: "Show me highly rated dishes that match my preferences.",
    },
  ];

  return (
    <section className="chat-panel" aria-label="Genie conversation">
      <div className="chat-panel-heading">
        <div className="chat-avatar">
          <Sparkles size={19} />
        </div>
        <div>
          <h2>Genie</h2>
          <p>AI food assistant</p>
        </div>
        <span className="connection-label">
          <span /> MCP-enabled
        </span>
      </div>

      <ContextSuggestions
        userId={user.id}
        city={user.city}
        disabled={busy || disabled || voiceRecording}
        onSuggest={() =>
          onSend("Suggest food for the current time and weather")
        }
      />

      {lastOrderId && (
        <LiveOrderCard
          key={lastOrderId}
          orderId={lastOrderId}
          compact
          disabled={busy || disabled || voiceRecording}
          onOpenOrders={onOpenOrders}
        />
      )}

      <div
        className="chat-scroll"
        ref={scrollRef}
        aria-label="Conversation messages"
      >
        {messages.length === 0 && (
          <div className="chat-welcome">
            <div className="food-hero">
              <div className="food-hero-copy">
                <span className="hero-kicker">
                  <Sparkles size={15} /> Your dining assistant
                </span>

                <h1>What are you craving today?</h1>

                <p>
                  Find your next favourite meal in {user.city},
                  tailored to your taste and preferences.
                </p>
              </div>
            </div>

            <p className="suggestion-heading">Try asking Genie</p>

            <div className="suggestion-grid">
              {prompts.map(prompt => (
                <button
                  key={prompt.label}
                  type="button"
                  className="suggestion-card"
                  disabled={busy || disabled || voiceRecording}
                  onClick={() => onSend(prompt.message)}
                >
                  <span className="suggestion-icon">{prompt.icon}</span>

                  <span>
                    <strong>{prompt.label}</strong>
                    <small>{prompt.description}</small>
                  </span>

                  <span className="suggestion-arrow">
                    <Send size={14} />
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="message-list">
          {messages.map(message => (
            <div
              key={message.id}
              className={`message-row ${message.role}`}
            >
              {message.role === "assistant" && (
                <span className="message-avatar">
                  <Sparkles size={16} />
                </span>
              )}

              <div className="message-body">
                <span className="message-author">
                  {message.role === "assistant" ? "Genie" : "You"}
                </span>

                {!!message.tools?.length && (
                  <ToolTimeline tools={message.tools} />
                )}

                {message.content && (
                  <MessageText content={message.content} />
                )}

                {message.metrics && (
                  <details className="turn-metrics">
                    <summary>
                      {message.metrics.tool_calls} tool calls
                      {" | "}
                      {(message.metrics.latency_ms / 1000).toFixed(1)}s
                    </summary>

                    <p>
                      Provider: {message.metrics.provider}
                      {" | "}
                      Model: {message.metrics.model}
                    </p>

                    <p>
                      Input: {message.metrics.input_tokens} tokens
                      {" | "}
                      Output: {message.metrics.output_tokens} tokens
                    </p>
                  </details>
                )}
              </div>
            </div>
          ))}
        </div>

        {busy && (
          <div className="thinking-status" role="status">
            <LoaderCircle className="spin" size={17} />
            {status || "Genie is working on your request..."}
          </div>
        )}
      </div>

      <div className="chat-composer">
        {usual && (
          <button
            type="button"
            className="usual-suggestion"
            title="Prepare your previously ordered favourite"
            disabled={busy || disabled || voiceRecording}
            onClick={() => onSend("Order my usual")}
          >
            <Sparkles size={15} />
            <span>
              Your usual: <strong>{usual.dish_name}</strong>
              {" from "}{usual.restaurant_name}
            </span>
            <span className="usual-repeat">Repeat</span>
          </button>
        )}
        <form
          className="composer-box"
          onSubmit={event => {
            event.preventDefault();
            submit();
          }}
        >
          <textarea
            rows={1}
            maxLength={2000}
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={event => {
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                submit();
              }
            }}
            placeholder="Tell Genie what you are craving..."
            aria-label="Message Genie"
          />

          <button
            className="send-button"
            type="submit"
            disabled={!input.trim() || busy || disabled || voiceRecording}
            aria-label="Send message"
          >
            <Send size={19} />
          </button>
        </form>

        <VoiceControls
          disabled={busy || disabled}
          listening={voiceRecording}
          reply={latestReply}
          onListeningChange={setVoiceRecording}
          onTranscript={transcript => {
            setInput(previous =>
              [previous.trim(), transcript.trim()]
                .filter(Boolean)
                .join(" ")
                .slice(0, 2000)
            );
          }}
        />

        <p className="composer-note">
          Genie always requires your confirmation before placing an order.
        </p>
      </div>
    </section>
  );
}




