import {
  EventType, openAIConversationMessageFormat, openAIResponsesAdapter,
  type MessageFormat, type StreamProtocolAdapter,
} from "@openuidev/react-ui";

// What a backend speaks. Everything past this point sees OpenUI's own messages
// and AG-UI events, so another protocol is another ChatFormat and nothing else.
export interface ChatFormat {
  /** The conversation, as the request body's `messages`. */
  messages: MessageFormat;
  /** The streamed answer as AG-UI events: TEXT_MESSAGE_START before each text, reasoning as REASONING_MESSAGE_CONTENT. */
  stream: StreamProtocolAdapter;
}

/** The OpenAI Responses API: input items in, Responses events as SSE out. */
export const openAIResponses: ChatFormat = {
  messages: {
    toApi: (messages) => openAIConversationMessageFormat.toApi(messages),
    // The API takes a text as a string too, and that is how toApi sends it: a server may store it so.
    fromApi: (items) =>
      openAIConversationMessageFormat.fromApi(
        (items as { type?: string; role?: string; content?: unknown }[]).map((item) =>
          typeof item.content === "string"
            ? { ...item, type: "message", content: [{ type: item.role === "assistant" ? "output_text" : "input_text", text: item.content }] }
            : item,
        ),
      ),
  },
  stream: withReasoning(openAIResponsesAdapter()),
};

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

// OpenUI's Responses adapter skips reasoning. Hand it one line at a time, only
// when it asks, and keep the reasoning lines: that way each piece comes out as
// soon as it arrives, and still before the call or text that follows it.
function withReasoning(adapter: StreamProtocolAdapter): StreamProtocolAdapter {
  return {
    async *parse(response) {
      if (!response.body) throw new Error("No response body");
      const lines = linesOf(response.body);
      const encoder = new TextEncoder();
      let reasoning = "";
      let arrived = () => {};
      const rest = new ReadableStream<Uint8Array>({
        async pull(controller) {
          for (;;) {
            const { done, value } = await lines.next();
            if (done) return controller.close();
            const delta = reasoningIn(value);
            if (!delta) return controller.enqueue(encoder.encode(`${value}\n`));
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
        yield value;
        next = events.next();
      }
    },
  };
}
