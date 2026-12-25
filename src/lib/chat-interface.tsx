"use client";

import {
  EventType, GenUIUserMessage, TimelineEntry, useThread,
  type ChatLLM, type StreamProtocolAdapter, type ToolActivity, type UserMessage,
} from "@openuidev/react-ui";
import { memo, use, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { withoutPreviews, withPreviews, type PreviewLibrary } from "./answer-preview";
import { TextsContext } from "./chat-texts";
import { outgoing } from "./replies";
import { boldParts, createReasoning, noReasoning, traceSteps } from "./trace";

// The SDK sends the same user message object it renders. Keep the reasoning
// outside the serialized message and release it when the turn goes away.
const reasoning = new WeakMap<UserMessage, ReturnType<typeof createReasoning>>();
function reasoningFor(message: UserMessage) {
  let store = reasoning.get(message);
  if (!store) {
    store = createReasoning();
    reasoning.set(message, store);
  }
  return store;
}

const Thought = memo(function Thought({ text, live, open }: { text: string; live: boolean; open: boolean }) {
  const body = useRef<HTMLElement>(null);
  const follow = useRef(true);
  useEffect(() => {
    const el = body.current;
    if (el && live && follow.current) el.scrollTop = el.scrollHeight;
  }, [live, text]);
  // Closed, the summary shows its first lines.
  return (
    <details className="chat-thought" open={open}>
      <summary
        ref={body}
        onScroll={({ currentTarget: el }) => {
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 12;
        }}
      >
        {boldParts(text).map((part, i) => (i % 2 ? part && <strong key={i}>{part}</strong> : part))}
      </summary>
    </details>
  );
});

function ToolStep({ activity, live }: { activity: ToolActivity; live: boolean }) {
  const [open, setOpen] = useState(false);
  return <TimelineEntry activity={activity} isLast={live} forceDefault open={open} onOpenChange={setOpen} />;
}

function QuestionWithTrace({ message }: { message: UserMessage }) {
  const texts = use(TextsContext);
  const store = reasoningFor(message);
  const notes = useSyncExternalStore(store.subscribe, store.read, () => noReasoning);
  const messages = useThread((s) => s.messages);
  const isRunning = useThread((s) => s.isRunning);
  const turn = messages.slice(messages.findIndex((m) => m.id === message.id) + 1);
  const next = turn.findIndex((m) => m.role === "user");
  if (next >= 0) turn.length = next;
  // Text alone is the answer; text with calls is part of the way there.
  const working = isRunning && next < 0 && !turn.some((m) => m.role === "assistant" && m.content && !m.toolCalls?.length);
  const steps = traceSteps(turn, notes, working);
  return (
    <>
      <GenUIUserMessage message={message} />
      {steps.length > 0 && (
        <details className="chat-trace" open={working} data-working={working || undefined} lang={/\p{Script=Han}/u.test(texts.thought) ? "zh-CN" : undefined}>
          <summary>{working ? texts.thinking : texts.thought}</summary>
          <div>
            {steps.map((step) =>
              step.type === "tool" ? (
                <ToolStep key={step.id} activity={step.activity} live={working} />
              ) : (
                <Thought key={step.id} text={step.text} live={step.live} open={step.live || steps.length === 1} />
              ),
            )}
          </div>
        </details>
      )}
    </>
  );
}

// The question's trace shows the calls among the reasoning, so the chat's own list of them is not needed.
const NoTimeline = () => null;

type ReasoningStore = ReturnType<typeof createReasoning>;

/** The same events without the reasoning, which goes to the trace of the question asked. */
function withTrace(adapter: StreamProtocolAdapter, storeOf: (response: Response) => ReasoningStore | undefined): StreamProtocolAdapter {
  return {
    async *parse(response) {
      if (response.status === 204) return; // taken, but nobody answers now: a person may later
      const store = storeOf(response);
      for await (const event of adapter.parse(response)) {
        if (event.type === EventType.REASONING_MESSAGE_CONTENT) {
          store?.append(event.delta);
          continue;
        }
        if (event.type === EventType.TOOL_CALL_START) store?.called(event.toolCallId);
        yield event;
      }
    },
  };
}

/** Any backend's llm, with answers shown as they stream and a trace of how each came about. */
export function chatInterface(backend: ChatLLM, library: PreviewLibrary) {
  const asked = new WeakMap<Response, ReasoningStore>();
  const llm: ChatLLM = {
    streamProtocol: withPreviews(withTrace(backend.streamProtocol, (response) => asked.get(response)), library),
    async send(params) {
      const messages = outgoing(params.messages).map((message) =>
        message.role === "assistant" && message.content ? { ...message, content: withoutPreviews(message.content) } : message,
      );
      const response = await backend.send({ ...params, messages });
      const question = params.messages.at(-1);
      if (response.ok && question?.role === "user") {
        const store = reasoningFor(question);
        store.reset(); // a question can be sent again
        asked.set(response, store);
      }
      return response;
    },
  };
  return { llm, components: { UserMessage: QuestionWithTrace, ToolCallTimeline: NoTimeline } };
}
