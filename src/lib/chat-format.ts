import {
  EventType, openAIConversationMessageFormat, openAIResponsesAdapter,
  type AGUIEvent, type Message, type MessageFormat, type StreamProtocolAdapter,
} from "@openuidev/react-ui";
import type { ToolNote, TracedAnswer, TracedCall } from "./trace";

// What a backend speaks. Everything past this point sees OpenUI's own messages
// and AG-UI events, so another protocol is another ChatFormat and nothing else.
export interface ChatFormat {
  /** The conversation, as the request body's `messages`. */
  messages: MessageFormat;
  /**
   * The streamed answer as AG-UI events: TEXT_MESSAGE_START before each text, reasoning as REASONING_MESSAGE_CONTENT.
   * TOOL_CALL_START and TOOL_CALL_RESULT may carry a `title` and a `summary` for the person reading.
   */
  stream: StreamProtocolAdapter;
}

/** The OpenAI Responses API: input items in, Responses events as SSE out. */
export const openAIResponses: ChatFormat = {
  messages: {
    toApi: (messages) => openAIConversationMessageFormat.toApi(messages),
    fromApi: (items) => fromItems(items as Item[]),
  },
  stream: withExtras(openAIResponsesAdapter()),
};

/** The fields of an item that the chat reads beyond what OpenUI does. */
type Item = {
  id?: string;
  type?: string;
  role?: string;
  call_id?: string;
  content?: unknown;
  arguments?: unknown;
  output?: unknown;
  status?: string;
  title?: unknown;
  summary?: unknown;
};

const isFailed = (item: Item) => item.status === "failed" || (item.type === "function_call_output" && item.status === "incomplete");
/** The call that an item is about. */
function callOf({ type, id, call_id }: Item) {
  if (type === "function_call" || type === "function_call_output") return call_id;
  return type === "mcp_call" || type === "web_search_call" ? id : undefined;
}

function noteOf({ title, summary }: Item): ToolNote {
  return { ...(typeof title === "string" && title ? { title } : {}), ...(typeof summary === "string" && summary ? { summary } : {}) };
}

/** The text of a reasoning item, which has it as content or as a summary. */
function thoughtOf({ content, summary }: Item) {
  const parts = [content, summary].find((list) => Array.isArray(list) && list.length) as { text?: unknown }[] | undefined;
  return parts?.map((part) => part?.text).filter((text) => typeof text === "string").join("\n\n") ?? "";
}

/** A history, with the reasoning items and the calls' titles kept for the trace. */
function fromItems(items: Item[]): Message[] {
  const calls = new Map<string, Omit<TracedCall, "id" | "type" | "function">>();
  const thoughts = new Map<string, string>();
  const failed = new Set<string>();
  let thought = "";
  const prepared = items.flatMap((item) => {
    if (item.type === "reasoning") {
      thought = [thought, thoughtOf(item)].filter(Boolean).join("\n\n");
      return [];
    }
    let next = item;
    // The API takes a text as a string too, and that is how toApi sends it: a server may store it so.
    if (typeof item.content === "string") next = { ...item, type: "message", content: [{ type: item.role === "assistant" ? "output_text" : "input_text", text: item.content }] };
    if (item.type === "function_call_output") next = { ...item, output: item.output ?? "" };
    // A backend may leave out what is not for the reader. OpenUI counts on a string.
    if (item.type === "function_call" || item.type === "mcp_call") next = { ...item, arguments: item.arguments ?? "" };
    const call = callOf(item);
    if (call) {
      calls.set(call, { ...calls.get(call), ...noteOf(item) });
      if (isFailed(item)) failed.add(call);
    }
    // Reasoning belongs to the call or the answer that follows it.
    if (thought && item.type !== "function_call_output" && (call || next.type === "message")) {
      if (call) calls.set(call, { ...calls.get(call), thought });
      else if (next.role === "assistant") {
        next = { ...next, id: next.id ?? crypto.randomUUID() };
        thoughts.set(next.id!, thought);
      }
      thought = "";
    }
    return [next];
  });
  return openAIConversationMessageFormat.fromApi(prepared).map((message): Message => {
    if (message.role === "tool") return failed.has(message.toolCallId) ? { ...message, error: message.error ?? (message.content || "failed") } : message;
    if (message.role !== "assistant") return message;
    const own = thoughts.get(message.id);
    const toolCalls = message.toolCalls?.map((call) => (calls.has(call.id) ? { ...call, ...calls.get(call.id) } : call));
    return { ...message, ...(toolCalls ? { toolCalls } : {}), ...(own ? { thought: own } : {}) } as TracedAnswer;
  });
}

function reasoningIn(line: string): string {
  if (!line.startsWith("data:") || !line.includes('"response.reasoning_')) return "";
  try {
    const { type, delta } = JSON.parse(line.slice(5));
    const shown = type === "response.reasoning_text.delta" || type === "response.reasoning_summary_text.delta";
    return shown && typeof delta === "string" ? delta : "";
  } catch {
    return "";
  }
}

async function* linesOf(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  for (;;) {
    const { done, value } = await reader.read();
    const lines = (pending + (done ? decoder.decode() : decoder.decode(value, { stream: true }))).split("\n");
    pending = lines.pop() ?? "";
    yield* lines;
    if (!done) continue;
    if (pending) yield pending;
    return;
  }
}

/** The item of an event about one, if it says something about a call that OpenUI's adapter leaves out. */
function extrasIn(line: string): Item | null {
  if (!line.startsWith("data:") || !line.includes('"response.output_item.')) return null;
  try {
    const { item } = JSON.parse(line.slice(5)) as { item?: Item };
    return item && (isFailed(item) || Object.keys(noteOf(item)).length) ? item : null;
  } catch {
    return null;
  }
}

type Extras = ToolNote & { failed?: boolean };

/** The event of a call with its title, summary and failure. */
function annotate(event: AGUIEvent, extras: ReadonlyMap<string, Extras>): AGUIEvent {
  if (event.type !== EventType.TOOL_CALL_START && event.type !== EventType.TOOL_CALL_RESULT) return event;
  const { failed, ...note } = extras.get(event.toolCallId) ?? {};
  if (event.type === EventType.TOOL_CALL_START) return { ...event, ...note };
  return { ...event, ...note, ...(failed ? { isError: true, error: event.content || "failed" } : {}) } as AGUIEvent;
}

// OpenUI's Responses adapter skips reasoning and the words about a call. Hand it
// one line at a time, only when it asks, and keep what it would drop: that way
// each piece of reasoning comes out as soon as it arrives, and still before the
// call or text that follows it.
function withExtras(adapter: StreamProtocolAdapter): StreamProtocolAdapter {
  return {
    async *parse(response) {
      if (!response.body) throw new Error("No response body");
      const lines = linesOf(response.body);
      const encoder = new TextEncoder();
      const extras = new Map<string, Extras>();
      let reasoning = "";
      let arrived = () => {};
      const rest = new ReadableStream<Uint8Array>({
        async pull(controller) {
          for (;;) {
            const { done, value } = await lines.next();
            if (done) return controller.close();
            const delta = reasoningIn(value);
            if (!delta) {
              const item = extrasIn(value);
              const call = item && callOf(item);
              if (call) extras.set(call, { ...extras.get(call), ...noteOf(item), ...(isFailed(item) ? { failed: true } : {}) });
              return controller.enqueue(encoder.encode(`${value}\n`));
            }
            reasoning += delta;
            arrived();
          }
        },
      }, { highWaterMark: 0 });

      const events = adapter.parse(new Response(rest))[Symbol.asyncIterator]();
      let next = events.next();
      for (;;) {
        const more = new Promise<void>((resolve) => { arrived = resolve; });
        if (!reasoning) await Promise.race([next, more]);
        if (reasoning) {
          const delta = reasoning;
          reasoning = "";
          yield { type: EventType.REASONING_MESSAGE_CONTENT, messageId: "reasoning", delta };
          continue;
        }
        const { done, value } = await next;
        if (done) return;
        yield annotate(value, extras);
        next = events.next();
      }
    },
  };
}
