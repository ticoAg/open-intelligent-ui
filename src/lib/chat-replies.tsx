"use client";

import { MarkDownRenderer, useThread, useThreadList, type Message, type UserMessage } from "@openuidev/react-ui";
import type { Library } from "@openuidev/react-lang";
import { use, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Program } from "./chat-answer";
import type { ThreadStore } from "./chat-backend";
import { TextsContext } from "./chat-texts";
import { webUrl } from "./components/style";
import { replyInHost } from "./host";
import { apart, incoming, mergeHistory, readReply, toReply, type Handling, type ReplyEvent, type Subscribe } from "./replies";
import type { Sender } from "./reply-content";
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

/** Says who has taken over from the model, while someone has. */
export function HandledBy({ sender }: { sender: Sender }) {
  const texts = use(TextsContext);
  const avatar = webUrl(sender.avatar ?? "");
  return (
    <div className="chat-handling" role="status">
      {avatar && <img src={avatar} alt="" referrerPolicy="no-referrer" />}
      <span>{texts.joined.replace("{name}", () => sender.name)}</span>
    </div>
  );
}

const NEAR_THE_END = 160;

const scrollArea = () => document.querySelector(".openui-agent-thread-scroll-area");

type Listening = {
  subscribe: Subscribe;
  storage?: ThreadStore;
  /** Told who has the open thread, and null when it is left. */
  onHandling: (sender: Sender | null) => void;
  /** The thread listened to last, kept above this component. */
  followed: { current: string | undefined };
};

/** Puts what arrives into the open thread, after the answer in progress. */
export function Replies(props: Listening) {
  const threadId = useThreadList((s) => s.selectedThreadId);
  return threadId ? <Listen key={threadId} threadId={threadId} {...props} /> : null;
}

function Listen({ threadId, subscribe, storage, onHandling, followed }: Listening & { threadId: string }) {
  const messages = useThread((s) => s.messages);
  const loading = useThread((s) => s.isLoadingMessages);
  const busy = useThread((s) => s.isRunning) || loading;
  const appendMessages = useThread((s) => s.appendMessages);
  const setMessages = useThread((s) => s.setMessages);
  const [waiting, setWaiting] = useState<Exclude<ReplyEvent, Handling>[]>([]);
  useEffect(() => {
    // Listened to before: the chat was mounted anew, and what had not been shown went with it.
    if (followed.current === threadId) setWaiting((list) => [...list, "changed"]);
    followed.current = threadId;
    const stop = subscribe(threadId, (event) => {
      // Who has the conversation is not part of it, and need not wait for an answer to end.
      if (typeof event === "object" && "handledBy" in event) onHandling(event.handledBy);
      else setWaiting((list) => [...list, event]);
    });
    return () => {
      stop();
      onHandling(null);
    };
  }, [subscribe, threadId, onHandling, followed]);

  const last = messages.at(-1)?.id;
  const latest = useRef(last);
  useLayoutEffect(() => { latest.current = last; }, [last]);
  const shown = useRef<{ id: string; top: number } | null>(null);
  // Not animated and not in an animation frame: neither happens in a tab in the background, and a second
  // reply during the animation would find the user away from the end.
  const show = useCallback((id: string | undefined) => {
    const reply = id && document.querySelector(`[data-reply="${CSS.escape(id)}"]`);
    if (!reply) return;
    reply.scrollIntoView({ block: "nearest" });
    shown.current = { id, top: scrollArea()?.scrollTop ?? 0 };
  }, []);
  /** Whether the reply shown is still the last message and the user has not gone back since, however much has loaded above it. */
  const stayed = useCallback(() => !!shown.current && shown.current.id === latest.current && (scrollArea()?.scrollTop ?? 0) >= shown.current.top, []);
  const atTheEnd = useCallback(() => {
    const area = scrollArea();
    return stayed() || (!!area && area.scrollHeight - area.scrollTop - area.clientHeight < NEAR_THE_END);
  }, [stayed]);

  const arrived = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    show(arrived.current);
    arrived.current = undefined;
  }, [messages, show]);

  // A picture has no height until it loads, and then pushes down what follows it.
  useEffect(() => {
    const onLoad = (event: Event) => {
      if (event.target instanceof HTMLImageElement && scrollArea()?.contains(event.target) && stayed()) show(latest.current);
    };
    document.addEventListener("load", onLoad, true);
    return () => document.removeEventListener("load", onLoad, true);
  }, [show, stayed]);

  // A loaded conversation is scrolled to the user's last message, which leaves replies after it out of view.
  const loaded = !loading && !!last;
  useEffect(() => {
    if (!loaded) return;
    const timer = setTimeout(() => show(latest.current)); // after that scroll has started
    // Nothing scrolls in a closed panel, and a phone's keyboard takes the end out of view.
    const resized = new ResizeObserver(() => { if (stayed()) show(latest.current); });
    const area = scrollArea();
    if (area) resized.observe(area);
    return () => {
      clearTimeout(timer);
      resized.disconnect();
    };
  }, [loaded, show, stayed]);

  const now = useRef({ messages, busy });
  useEffect(() => { now.current = { messages, busy }; });

  useEffect(() => {
    if (busy || !waiting.length) return;
    setWaiting([]);
    const known = new Set(messages.map((m) => m.id));
    const replies = waiting.filter((event) => event !== "changed").filter(({ id }) => !known.has(id) && known.add(id));
    if (replies.length) {
      const follows = atTheEnd();
      appendMessages(...replies.map(toReply));
      for (const { id } of replies) replyInHost({ threadId, id });
      if (follows) arrived.current = replies.at(-1)!.id;
    }
    // Threads kept in this browser have nothing newer elsewhere.
    if (!waiting.includes("changed") || !storage || storage.saveMessages) return;
    storage.thread.getMessages(threadId).then((loaded) => {
      const { messages: before, busy: started } = now.current;
      if (started) return setWaiting((list) => ["changed", ...list]); // the user went on meanwhile: after that answer
      const next = mergeHistory(before, loaded);
      if (next.length === before.length && next.every((m, i) => m === before[i])) return;
      if (atTheEnd() && next.at(-1)!.id !== before.at(-1)?.id) arrived.current = next.at(-1)!.id;
      setMessages(next);
    }, (err) => console.error("Could not load the conversation again:", err));
  }, [busy, waiting, messages, appendMessages, setMessages, storage, threadId, atTheEnd]);
  return null;
}

/**
 * Keeps each answer in sight when another follows it, as two messages in one
 * response do. A loaded history comes apart already; this is for the rest.
 */
export function KeepAnswers() {
  const messages = useThread((s) => s.messages);
  const busy = useThread((s) => s.isRunning || s.isLoadingMessages);
  const setMessages = useThread((s) => s.setMessages);
  useLayoutEffect(() => {
    if (busy) return;
    const next = apart(messages);
    if (next !== messages) setMessages(next);
  }, [busy, messages, setMessages]);
  return null;
}

/** The same store, with the replies in a loaded history told apart from the model's answers. */
export function withReplies(storage: ThreadStore): ThreadStore {
  const { thread } = storage;
  const getMessages = async (threadId: string): Promise<Message[]> => incoming(await thread.getMessages(threadId));
  return { ...storage, thread: { ...thread, getMessages, listThreads: thread.listThreads.bind(thread), createThread: thread.createThread.bind(thread), updateThread: thread.updateThread.bind(thread), deleteThread: thread.deleteThread.bind(thread) } };
}
