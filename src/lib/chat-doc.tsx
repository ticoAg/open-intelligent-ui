"use client";

import {
  EventType, IconButton, useThreadList, type ChatLLM, type Message,
} from "@openuidev/react-ui";
import { Redo2, Undo2, X } from "lucide-react";
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import { useReadOnly } from "./chat-answer";
import type { BackendLLM } from "./chat-backend";
import { TextsContext } from "./chat-texts";
import { docInHost } from "./host";
import { createDocSession, readSaved, SAVE_DOC, type DocContent, type DocSession, type DocStore } from "./shared-doc";

/** The page's own controls call change; follow joins a change to the one it answers, for undo. With readOnly, change does nothing: show no controls. */
export type DocViewProps<T> = { data: T; change: (next: T, options?: { follow?: boolean }) => boolean; readOnly?: boolean };

export type AppDocument<T = unknown> = DocContent<T> & {
  name: string;
  icon: ReactNode;
  /** Draws the document beside the chat. */
  view: ComponentType<DocViewProps<T>>;
};

type Sessions = (threadId: string) => DocSession;

/** One session per thread, kept while the page is open so that undo survives switching threads. */
export function docSessions(content: DocContent, store: DocStore): Sessions {
  const sessions = new Map<string, DocSession>();
  return (threadId) => {
    let session = sessions.get(threadId);
    if (!session) sessions.set(threadId, (session = createDocSession(threadId, content, store)));
    return session;
  };
}

/** Sends the document along with each question, and takes the one save_doc returns out of the answer's stream. */
export function withDocument(backend: BackendLLM, sessions: Sessions): ChatLLM {
  const asked = new WeakMap<Response, DocSession>();
  return {
    streamProtocol: {
      async *parse(response) {
        const session = asked.get(response);
        const saves = new Set<string>();
        for await (const event of backend.streamProtocol.parse(response)) {
          if (event.type === EventType.TOOL_CALL_START && event.toolCallName === SAVE_DOC) saves.add(event.toolCallId);
          if (event.type === EventType.TOOL_CALL_RESULT && saves.has(event.toolCallId)) {
            const doc = readSaved(event.content);
            if (doc) session?.adopt(doc);
          }
          yield event;
        }
      },
    },
    async send(params) {
      const session = sessions(params.threadId);
      await session.settled();
      const { rev, data } = session.read();
      const response = await backend.send({ ...params, doc: { rev, data } });
      asked.set(response, session);
      return response;
    },
  };
}

function useDoc(sessions: Sessions, threadId: string) {
  const session = sessions(threadId);
  useEffect(() => void session.open(), [session]);
  return [session, useSyncExternalStore(session.subscribe, session.read, session.read)] as const;
}

/** Whether the turn that ends in this answer saved the document. */
function savedDoc(messages: Message[], id: string) {
  const end = messages.findIndex((m) => m.id === id);
  const start = messages.findLastIndex((m, i) => i < end && m.role === "user");
  const turn = messages.slice(start + 1, end + 1);
  const saves = new Set(turn.flatMap((m) => (m.role === "assistant" ? (m.toolCalls ?? []) : [])).filter((c) => c.function.name === SAVE_DOC).map((c) => c.id));
  return turn.some((m) => m.role === "tool" && saves.has(m.toolCallId) && readSaved(m.content) !== null);
}

const PaneOpen = createContext<{ open: boolean; setOpen: (open: boolean) => void }>({ open: false, setOpen() {} });

const isPaneEntry = (state: unknown) => !!(state as { oiuDoc?: boolean } | null)?.oiuDoc;

/**
 * Whether the document covers the chat, where there is no room for both. Opening
 * it adds an entry to the browser's history, so that a phone's back button, in a
 * browser or a WebView, returns to the chat instead of leaving it.
 */
export function DocPaneProvider({ children }: { children: ReactNode }) {
  const [open, setShown] = useState(false);
  const leaving = useRef(false); // going back takes a moment, and a second time would leave the chat
  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      leaving.current = false;
      setShown(isPaneEntry(event.state));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const setOpen = useCallback((next: boolean) => {
    if (next === isPaneEntry(window.history.state)) setShown(next);
    else if (next) {
      window.history.pushState({ ...window.history.state, oiuDoc: true }, "");
      setShown(true);
    } else if (!leaving.current) {
      leaving.current = true;
      window.history.back(); // popstate closes it
    }
  }, []);
  return <PaneOpen value={useMemo(() => ({ open, setOpen }), [open, setOpen])}>{children}</PaneOpen>;
}

/** Under the answer that saved the document, where it has no room beside the chat. */
export function OpenDoc({ document, messages, id }: { document: AppDocument; messages: Message[]; id: string }) {
  const { setOpen } = use(PaneOpen);
  return savedDoc(messages, id) && (
    <button type="button" className="doc-open" onClick={() => setOpen(true)}>
      {document.icon}
      {document.name}
    </button>
  );
}

type Side = { document: AppDocument; sessions: Sessions };

/** Opens the document where it has no room beside the chat; hidden by CSS elsewhere. */
export function DocToggle({ document, sessions }: Side) {
  const threadId = useThreadList((s) => s.selectedThreadId);
  return threadId ? <Toggle document={document} sessions={sessions} threadId={threadId} /> : null;
}

function Toggle({ document, sessions, threadId }: Side & { threadId: string }) {
  const [, { rev }] = useDoc(sessions, threadId);
  const { setOpen } = use(PaneOpen);
  return rev > 0 && <IconButton className="doc-toggle" size="medium" variant="tertiary" icon={document.icon} aria-label={document.name} onClick={() => setOpen(true)} />;
}

/** The document beside the chat, from its first save on. */
export function DocPane({ document, sessions }: Side) {
  const threadId = useThreadList((s) => s.selectedThreadId);
  const { setOpen } = use(PaneOpen);
  useEffect(() => setOpen(false), [threadId, setOpen]); // also after a reload with it open
  return threadId ? <Pane key={threadId} document={document} sessions={sessions} threadId={threadId} /> : null;
}

const refuse = () => false;

function Pane({ document, sessions, threadId }: Side & { threadId: string }) {
  const [session, { rev, data, canUndo, canRedo, notice }] = useDoc(sessions, threadId);
  const { open, setOpen } = use(PaneOpen);
  const texts = use(TextsContext);
  const readOnly = useReadOnly();
  useEffect(() => { if (rev) docInHost({ threadId, rev }); }, [threadId, rev]);
  if (!rev) return null;
  const View = document.view;
  return (
    <section className="doc-pane" data-open={open || undefined} aria-label={document.name}>
      <header>
        {!readOnly && (
          <>
            <IconButton size="small" variant="tertiary" icon={<Undo2 size="1em" />} aria-label={texts.undo} disabled={!canUndo} onClick={session.undo} />
            <IconButton size="small" variant="tertiary" icon={<Redo2 size="1em" />} aria-label={texts.redo} disabled={!canRedo} onClick={session.redo} />
          </>
        )}
        <IconButton className="doc-close" size="small" variant="tertiary" icon={<X size="1em" />} aria-label={texts.backToChat} onClick={() => setOpen(false)} />
      </header>
      {notice && (
        <p className="doc-notice" role="status">
          {notice === "replaced" ? texts.replaced : texts.unsaved}
          {notice === "unsaved" && <button type="button" onClick={session.retry}>{texts.tryAgain}</button>}
        </p>
      )}
      <div className="doc-view">
        <View data={data} change={readOnly ? refuse : session.change} readOnly={readOnly} />
      </div>
    </section>
  );
}
