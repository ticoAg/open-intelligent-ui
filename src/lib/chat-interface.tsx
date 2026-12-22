"use client";

import {
  fetchLLM, GenUIUserMessage, openAIConversationMessageFormat, openAIResponsesAdapter,
  useThread, type ChatLLM, type UserMessage,
} from "@openuidev/react-ui";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { withBase } from "./base-path";
import { observeReasoning } from "./reasoning";

// The SDK sends the same user message object it renders. Keep the extra
// text outside the serialized message and release it when the turn goes away.
function createNotes() {
  let text = "";
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    read: () => text,
    append(delta: string) {
      text += delta;
      for (const notify of listeners) notify();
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
  const thinking = useThread((s) => s.isRunning && s.messages.at(-1) === message);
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

export function chatInterface(path: string) {
  const base = fetchLLM({
    url: withBase(path),
    streamAdapter: openAIResponsesAdapter(),
    messageFormat: openAIConversationMessageFormat,
  });
  const llm: ChatLLM = {
    streamProtocol: base.streamProtocol,
    async send(params) {
      const response = await base.send(params);
      const question = params.messages.at(-1);
      if (!response.ok || !response.body || question?.role !== "user") return response;
      const stream = response.body.pipeThrough(observeReasoning(notesFor(question).append));
      return new Response(stream, response);
    },
  };
  return { llm, components: { UserMessage: QuestionWithReasoning } };
}
