"use client";

import { MarkDownRenderer, useThread, useThreadList, type Message, type UserMessage } from "@openuidev/react-ui";
import type { Library } from "@openuidev/react-lang";
import { useEffect, useMemo, useRef, useState } from "react";
import { Program } from "./chat-answer";
import type { ThreadStore } from "./chat-backend";
import { webUrl } from "./components/style";
import { replyInHost } from "./host";
import { incoming, mergeHistory, readReply, toReply, type ReplyEvent, type Subscribe } from "./replies";
import type { DocSession } from "./shared-doc";

/** A message from a person, with their name and picture. */
export function Reply({ message, library, sessions }: { message: UserMessage; library: Library; sessions?: (threadId: string) => DocSession }) {
  const threadId = useThreadList((s) => s.selectedThreadId);
  const { content, format, sender } = useMemo(() => readReply(message), [message]);
  const avatar = webUrl(sender.avatar ?? "");
  return (
    <div className="chat-reply" data-reply={message.id}>
      {avatar ? <img src={avatar} alt="" referrerPolicy="no-referrer" /> : <span aria-hidden>{[...sender.name][0]}</span>}
      <div>
        <b>{sender.name}</b>
        {format === "openui" ? (
          <Program message={message} isStreaming={false} library={library} session={(threadId && sessions?.(threadId)) || null} />
        ) : (
          <MarkDownRenderer textMarkdown={content} />
        )}
      </div>
    </div>
  );
}

const NEAR_THE_END = 160;

/** Puts what arrives into the open thread, after the answer in progress. */
export function Replies({ subscribe, storage }: { subscribe: Subscribe; storage?: ThreadStore }) {
  const threadId = useThreadList((s) => s.selectedThreadId);
  return threadId ? <Listen key={threadId} threadId={threadId} subscribe={subscribe} storage={storage} /> : null;
}

function Listen({ threadId, subscribe, storage }: { threadId: string; subscribe: Subscribe; storage?: ThreadStore }) {
  const messages = useThread((s) => s.messages);
  const busy = useThread((s) => s.isRunning || s.isLoadingMessages);
  const appendMessages = useThread((s) => s.appendMessages);
  const setMessages = useThread((s) => s.setMessages);
  const [waiting, setWaiting] = useState<ReplyEvent[]>([]);
  useEffect(() => subscribe(threadId, (event) => setWaiting((list) => [...list, event])), [subscribe, threadId]);

  const now = useRef({ messages, busy });
  useEffect(() => { now.current = { messages, busy }; });

  useEffect(() => {
    if (busy || !waiting.length) return;
    setWaiting([]);
    const known = new Set(messages.map((m) => m.id));
    const replies = waiting.filter((event) => event !== "changed").filter(({ id }) => !known.has(id) && known.add(id));
    if (replies.length) {
      const area = document.querySelector(".openui-agent-thread-scroll-area");
      const follows = area && area.scrollHeight - area.scrollTop - area.clientHeight < NEAR_THE_END;
      appendMessages(...replies.map(toReply));
      for (const { id } of replies) replyInHost({ threadId, id });
      if (follows) requestAnimationFrame(() => area.querySelector(`[data-reply="${CSS.escape(replies.at(-1)!.id)}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
    }
    // Threads kept in this browser have nothing newer elsewhere.
    if (!waiting.includes("changed") || !storage || storage.saveMessages) return;
    storage.thread.getMessages(threadId).then((loaded) => {
      const { messages: shown, busy: started } = now.current;
      if (started) return setWaiting((list) => ["changed", ...list]); // the user went on meanwhile: after that answer
      const next = mergeHistory(shown, loaded);
      if (next.length !== shown.length || next.some((m, i) => m !== shown[i])) setMessages(next);
    }, (err) => console.error("Could not load the conversation again:", err));
  }, [busy, waiting, messages, appendMessages, setMessages, storage, threadId]);
  return null;
}

/** The same store, with the replies in a loaded history told apart from the model's answers. */
export function withReplies(storage: ThreadStore): ThreadStore {
  const { thread } = storage;
  const getMessages = async (threadId: string): Promise<Message[]> => incoming(await thread.getMessages(threadId));
  return { ...storage, thread: { ...thread, getMessages, listThreads: thread.listThreads.bind(thread), createThread: thread.createThread.bind(thread), updateThread: thread.updateThread.bind(thread), deleteThread: thread.deleteThread.bind(thread) } };
}
