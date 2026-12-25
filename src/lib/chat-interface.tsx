"use client";

import {
  EventType, GenUIUserMessage, TimelineEntry, toolLabel, useThread, useToolLabels,
  type ChatLLM, type Message, type StreamProtocolAdapter, type ToolActivity, type UserMessage,
} from "@openuidev/react-ui";
import { Check, LoaderCircle, X } from "lucide-react";
import { memo, use, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { withoutPreviews, withPreviews, type PreviewLibrary } from "./answer-preview";
import { TextsContext } from "./chat-texts";
import { sentInHost } from "./host";
import { isBreak, isReply, outgoing } from "./replies";
import { boldParts, createReasoning, noReasoning, traceSteps, type ToolNote, type TraceStep } from "./trace";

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

/** One line for a call: its state, what it is, and what came of it. Its arguments and result are not for the reader. */
function ToolRow({ step, running }: { step: Extract<TraceStep, { type: "tool" }>; running: boolean }) {
  const texts = use(TextsContext);
  const labels = useToolLabels();
  const { activity, title, summary } = step;
  // Once the answer is over, a call without a result has not worked.
  const state = activity.status === "complete" ? "done" : activity.status === "error" || !running ? "failed" : "running";
  const label = title ?? toolLabel(state === "done" ? "complete" : state === "failed" ? "error" : "streaming", activity.toolName, labels);
  const [Icon, name] = state === "done" ? [Check, texts.toolDone] : state === "failed" ? [X, texts.toolFailed] : [LoaderCircle, texts.toolRunning];
  return (
    <div className="chat-tool" data-state={state}>
      <Icon size={14} role="img" aria-label={name} aria-hidden={false} />
      <div>
        <span>{label}</span>
        {summary && <small title={summary}>{summary}</small>}
      </div>
    </div>
  );
}

function QuestionWithTrace({ message, toolDetails }: { message: UserMessage; toolDetails: boolean }) {
  const texts = use(TextsContext);
  const store = reasoningFor(message);
  const notes = useSyncExternalStore(store.subscribe, store.read, () => noReasoning);
  const messages = useThread((s) => s.messages);
  const isRunning = useThread((s) => s.isRunning);
  const turn = messages.slice(messages.findIndex((m) => m.id === message.id) + 1);
  const next = turn.findIndex((m) => m.role === "user");
  if (next >= 0) turn.length = next;
  const running = isRunning && next < 0;
  // Text alone is the answer; text with calls is part of the way there.
  const working = running && !turn.some((m) => m.role === "assistant" && m.content && !m.toolCalls?.length);
  const steps = traceSteps(turn, notes, working);
  // Open while the answer is on the way, unless the reader has said otherwise.
  const [chosen, setChosen] = useState<boolean>();
  const open = chosen ?? running;
  return (
    <>
      {!isBreak(message) && <GenUIUserMessage message={message} />}
      {steps.length > 0 && (
        <details className="chat-trace" open={open} data-working={working || undefined} lang={/\p{Script=Han}/u.test(texts.thought) ? "zh-CN" : undefined}>
          <summary
            onClick={(e) => {
              e.preventDefault();
              setChosen(!open);
            }}
          >
            {working ? texts.thinking : texts.thought}
          </summary>
          <div>
            {steps.map((step) =>
              step.type === "thought" ? (
                <Thought key={step.id} text={step.text} live={step.live} open={step.live || steps.length === 1} />
              ) : toolDetails ? (
                <ToolStep key={step.id} activity={step.activity} live={working} />
              ) : (
                <ToolRow key={step.id} step={step} running={running} />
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
        if (event.type === EventType.TOOL_CALL_START || event.type === EventType.TOOL_CALL_RESULT) store?.note(event.toolCallId, event as ToolNote);
        yield event;
      }
    },
  };
}

/** The messages as they are saved: each call with the title and summary that the stream gave it. */
export function withNotes(messages: Message[]): Message[] {
  let notes: ReadonlyMap<string, ToolNote> | undefined;
  return messages.map((message) => {
    if (message.role === "user") notes = reasoning.get(message)?.read().notes;
    if (message.role !== "assistant" || !message.toolCalls?.some((call) => notes?.has(call.id))) return message;
    return { ...message, toolCalls: message.toolCalls.map((call) => ({ ...call, ...notes!.get(call.id) })) };
  });
}

/** toolDetails: each call opens to its arguments and result, for readers who may see them. */
export function chatInterface(backend: ChatLLM, library: PreviewLibrary, { toolDetails = false } = {}) {
  const asked = new WeakMap<Response, ReasoningStore>();
  const refused = new WeakSet<Message>(); // questions the backend did not take
  const llm: ChatLLM = {
    streamProtocol: withPreviews(withTrace(backend.streamProtocol, (response) => asked.get(response)), library),
    async send(params) {
      const question = params.messages.at(-1);
      const messages = outgoing(params.messages).map((message) =>
        message.role === "assistant" && message.content ? { ...message, content: withoutPreviews(message.content) } : message,
      );
      let response: Response | undefined;
      try {
        response = await backend.send({ ...params, messages });
      } finally {
        if (question && !response?.ok) refused.add(question);
      }
      if (response.ok && question?.role === "user") {
        const first = params.messages.filter((m) => m.role === "user" && !isReply(m) && !isBreak(m) && !refused.has(m)).length === 1;
        sentInHost({ threadId: params.threadId, first });
        const store = reasoningFor(question);
        store.reset(); // a question can be sent again
        asked.set(response, store);
      }
      return response;
    },
  };
  const UserMessage = ({ message }: { message: UserMessage }) => <QuestionWithTrace message={message} toolDetails={toolDetails} />;
  return { llm, components: { UserMessage, ToolCallTimeline: NoTimeline } };
}
