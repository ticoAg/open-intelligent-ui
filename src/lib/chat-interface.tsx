"use client";

import {
  fetchLLM, GenUIUserMessage, openAIConversationMessageFormat, openAIResponsesAdapter,
  useThread, type ChatLLM, type UserMessage,
} from "@openuidev/react-ui";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { withoutPreviews, withPreviews, type PreviewLibrary } from "./answer-preview";
import { withBase } from "./base-path";
import { observeReasoning } from "./reasoning";

// The SDK sends the same user message object it renders. Keep the extra
// text outside the serialized message and release it when the turn goes away.
function createNotes() {
  let text = "";
  let frame = 0;
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    read: () => text,
    append(delta: string) {
      text += delta;
      // Tokens can arrive far faster than the screen refreshes; render once per frame.
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        for (const notify of listeners) notify();
      });
    },
  };
}

const notes = new WeakMap<UserMessage, ReturnType<typeof createNotes>>();
function notesFor(message: UserMessage) {
  let store = notes.get(message);
  if (!store) {
    store = createNotes();
    notes.set(message, store);
  }
  return store;
}

function QuestionWithReasoning({ message }: { message: UserMessage }) {
  const store = notesFor(message);
  const text = useSyncExternalStore(store.subscribe, store.read, store.read);
  // Tool calls and their results follow the question too; only answer text ends the thinking.
  const thinking = useThread((s) => s.isRunning && !s.messages.slice(s.messages.lastIndexOf(message) + 1).some((m) => m.role === "user" || (m.role === "assistant" && m.content)));
  const body = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  useEffect(() => {
    const el = body.current;
    if (el && thinking && follow.current) el.scrollTop = el.scrollHeight;
  }, [thinking, text]);
  return (
    <>
      <GenUIUserMessage message={message} />
      {text && (
        <details className="chat-reasoning" open={thinking} lang="zh-CN">
          <summary>{thinking ? "正在思考…" : "思考过程"}</summary>
          <div
            ref={body}
            tabIndex={0}
            onScroll={({ currentTarget: el }) => {
              follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 12;
            }}
          >
            {text}
          </div>
        </details>
      )}
    </>
  );
}

export function chatInterface(path: string, library: PreviewLibrary) {
  const base = fetchLLM({
    url: withBase(path),
    streamAdapter: withPreviews(openAIResponsesAdapter(), library),
    messageFormat: openAIConversationMessageFormat,
  });
  const llm: ChatLLM = {
    streamProtocol: base.streamProtocol,
    async send(params) {
      const messages = params.messages.map((message) =>
        message.role === "assistant" && message.content ? { ...message, content: withoutPreviews(message.content) } : message,
      );
      const response = await base.send({ ...params, messages });
      const question = params.messages.at(-1);
      if (!response.ok || !response.body || question?.role !== "user") return response;
      const stream = response.body.pipeThrough(observeReasoning(notesFor(question).append));
      return new Response(stream, response);
    },
  };
  return { llm, components: { UserMessage: QuestionWithReasoning } };
}
