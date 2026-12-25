"use client";

import { useThread, useThreadList, type Message, type Thread } from "@openuidev/react-ui";
import { useEffect } from "react";
import { withoutPreviews } from "./answer-preview";
import type { ThreadStore } from "./chat-backend";
import { DocConflict, readDoc, type DocStore } from "./shared-doc";

// Threads and their messages in the browser's localStorage, so a conversation
// survives switching threads and reloading the page. Assistant messages keep
// their page state (what the user typed, ticked or moved), which the chat
// saves into the message itself.

// prefix keeps each app's threads apart.
// VERSION is in every key. Bump it when saved answers would no longer render
// (the component library changed its components or their argument order): the
// next load deletes every chat saved under an older version.
const VERSION = "v2";
const threadsKey = (prefix: string) => `${prefix}:${VERSION}:threads`;
const messagesKeyFor = (prefix: string) => (id: string) => `${prefix}:${VERSION}:messages:${id}`;
const docKeyFor = (prefix: string) => (id: string) => `${prefix}:${VERSION}:doc:${id}`;
const MAX_THREADS = 50;

// "oiu:threads", "oiu:messages:<id>" (before versions) or "oiu:v1:..." -> removed
function deleteOlderChats(prefix: string) {
  try {
    const current = `${prefix}:${VERSION}:`;
    const stale = Object.keys(localStorage).filter((k) => k.startsWith(`${prefix}:`) && !k.startsWith(current));
    for (const key of stale) localStorage.removeItem(key);
  } catch {
    // Blocked storage: nothing was saved to delete.
  }
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Full or blocked storage: the chat keeps working, unsaved.
  }
}

const titleOf = (message: Message) => {
  const text = typeof message.content === "string" ? message.content : "";
  return text.replace(/\s+/g, " ").trim().slice(0, 60) || "New chat";
};

export function localChatStorage(prefix: string): ThreadStore {
  deleteOlderChats(prefix);
  const THREADS = threadsKey(prefix);
  const messagesKey = messagesKeyFor(prefix);
  const docKey = docKeyFor(prefix);
  const forget = (id: string) => {
    localStorage.removeItem(messagesKey(id));
    localStorage.removeItem(docKey(id));
  };
  return {
    thread: {
      async listThreads() {
        return { threads: read<Thread[]>(THREADS, []) };
      },
      async createThread(firstMessage) {
        const thread: Thread = { id: crypto.randomUUID(), title: titleOf(firstMessage as Message), createdAt: new Date().toISOString() };
        const threads = [thread, ...read<Thread[]>(THREADS, [])];
        for (const old of threads.slice(MAX_THREADS)) forget(old.id);
        write(THREADS, threads.slice(0, MAX_THREADS));
        write(messagesKey(thread.id), [firstMessage]);
        return thread;
      },
      async getMessages(threadId) {
        const saved = read<Message[] | null>(messagesKey(threadId), null);
        if (saved) return saved;
        if (read<Thread[]>(THREADS, []).some((t) => t.id === threadId)) return [];
        throw Object.assign(new Error("No such conversation"), { status: 404 });
      },
      async updateThread(thread) {
        write(THREADS, read<Thread[]>(THREADS, []).map((t) => (t.id === thread.id ? { ...t, ...thread, isPending: undefined } : t)));
        return thread;
      },
      async deleteThread(id) {
        write(THREADS, read<Thread[]>(THREADS, []).filter((t) => t.id !== id));
        try {
          forget(id);
        } catch {}
      },
    },
    saveMessages: (threadId, messages) => write(messagesKey(threadId), messages),
  };
}

/** Each thread's shared document, next to its messages. */
export function localDocs(prefix: string): DocStore {
  const key = docKeyFor(prefix);
  const load = (threadId: string) => readDoc(read<unknown>(key(threadId), null));
  return {
    load: async (threadId) => load(threadId),
    async save(threadId, data, baseRev) {
      const latest = load(threadId); // another tab may have saved
      if (latest && latest.rev !== baseRev) throw new DocConflict(latest);
      const doc = { rev: baseRev + 1, data };
      write(key(threadId), doc);
      return doc;
    },
    keep: (threadId, doc) => write(key(threadId), doc),
  };
}

/**
 * Saves the open thread's messages whenever they change and no answer is
 * streaming. Render it inside AgentInterface (it needs the chat store).
 */
export function SaveMessages({ save }: { save: NonNullable<ThreadStore["saveMessages"]> }) {
  const messages = useThread((s) => s.messages);
  const isRunning = useThread((s) => s.isRunning);
  const threadId = useThreadList((s) => s.selectedThreadId);
  // Written at once: a debounce would lose the last change when the user
  // switches threads right after it.
  useEffect(() => {
    if (!threadId || isRunning || messages.length === 0) return;
    save(threadId, messages.map((m) => (m.role === "assistant" && m.content ? { ...m, content: withoutPreviews(m.content) } : m)));
  }, [threadId, isRunning, messages, save]);
  return null;
}
