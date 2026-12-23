"use client";

import {
  EventType, IconButton, useThread, useThreadList,
  type AssistantMessage, type ChatLLM, type Message,
} from "@openuidev/react-ui";
import { BuiltinActionType, buildMessage, parseMessage, Renderer, type ActionEvent, type Library } from "@openuidev/react-lang";
import { Redo2, Undo2, X } from "lucide-react";
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import type { BackendLLM } from "./chat-backend";
import { docInHost } from "./host";
import { createDocSession, readSaved, SAVE_DOC, sameData, type DocContent, type DocSession, type DocStore } from "./shared-doc";

/** The page's own controls call change; follow joins a change to the one it answers, for undo. */
export type DocViewProps<T> = { data: T; change: (next: T, options?: { follow?: boolean }) => boolean };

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

/** What a click in an answer sends, as the chat's own message does it, but without the document: every question carries that already. */
export function actionMessage(event: ActionEvent) {
  const { $doc: _, ...form } = (event.formState ?? {}) as Record<string, unknown>;
  const details = event.params?.context;
  const context: unknown[] = [`User clicked: ${event.humanFriendlyMessage}`];
  if (Object.keys(form).length || details !== undefined) context.push(form);
  if (details !== undefined) context.push(details);
  const built = buildMessage({ content: event.humanFriendlyMessage, context });
  return event.humanFriendlyMessage ? built : built.slice(built.indexOf("\n") + 1);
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

/** Whether the document covers the chat, where there is no room for both. */
export function DocPaneProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <PaneOpen value={useMemo(() => ({ open, setOpen }), [open])}>{children}</PaneOpen>;
}

type Parts = { document: AppDocument; sessions: Sessions; library: Library; onAction: (event: ActionEvent) => void };

/**
 * The assistant message with the document as $doc. The chat's own component
 * saves every $variable into the message; the document must stay out of it,
 * or an old answer would put its old document over the current one.
 */
export function docAnswer(parts: Parts) {
  return function DocAnswer({ message, isStreaming = false }: { message: AssistantMessage; isStreaming?: boolean }) {
    const threadId = useThreadList((s) => s.selectedThreadId);
    return threadId && message.content ? <Answer {...parts} threadId={threadId} message={message} isStreaming={isStreaming} /> : null;
  };
}

function Answer({ document, sessions, library, onAction, threadId, message, isStreaming }: Parts & { threadId: string; message: AssistantMessage; isStreaming: boolean }) {
  const [session, { data }] = useDoc(sessions, threadId);
  const { setOpen } = use(PaneOpen);
  const processMessage = useThread((s) => s.processMessage);
  const updateMessage = useThread((s) => s.updateMessage);
  const saved = useThread((s) => savedDoc(s.messages, message.id));
  const [refused, setRefused] = useState(0);

  const { content, context, attributes } = useMemo(() => parseMessage(message.content ?? "", { streaming: isStreaming }), [message.content, isStreaming]);
  const own = useMemo(() => (Array.isArray(context) && context[0] && typeof context[0] === "object" ? (context[0] as Record<string, unknown>) : {}), [context]);
  const initialState = useMemo(() => ({ ...own, $doc: data }), [own, data]);

  // The renderer reports all its variables on any change. Only a $doc other than
  // the one it was given is an edit; it may still hold the one before that.
  const given = useRef<unknown>(undefined);
  useEffect(() => { given.current = data; }, [data]);

  const onStateUpdate = useCallback((state: Record<string, unknown>) => {
    const { $doc, ...rest } = state;
    if ($doc !== undefined && !sameData($doc, given.current)) {
      given.current = $doc;
      if (!session.change($doc)) setRefused((n) => n + 1); // start over from the valid document
    }
    if (sameData(rest, own)) return;
    updateMessage({ ...message, content: buildMessage({ content, attributes, context: Object.keys(rest).length ? [rest] : undefined }) });
  }, [session, own, updateMessage, message, content, attributes]);

  const act = useCallback((event: ActionEvent) => {
    const url = event.params?.url;
    if (event.type === BuiltinActionType.ContinueConversation) void processMessage({ role: "user", content: actionMessage(event) });
    else if (event.type === BuiltinActionType.OpenUrl) { if (typeof url === "string") window.open(url, "_blank"); }
    else onAction(event);
  }, [processMessage, onAction]);

  return (
    <div className="openui-shell-thread-message-assistant openui-shell-thread-message-assistant--without-logo">
      <div className="openui-shell-thread-message-assistant__content">
        {content && (
          <Renderer key={refused} response={content} library={library} isStreaming={isStreaming} initialState={initialState} onStateUpdate={onStateUpdate} onAction={act} />
        )}
        {saved && (
          <button type="button" className="doc-open" onClick={() => setOpen(true)}>
            {document.icon}
            {document.name}
          </button>
        )}
      </div>
    </div>
  );
}

type Side = Pick<Parts, "document" | "sessions">;

/** Opens the document where it has no room beside the chat; hidden by CSS elsewhere. */
export function DocToggle({ document, sessions }: Side) {
  const threadId = useThreadList((s) => s.selectedThreadId);
  return threadId ? <Toggle document={document} sessions={sessions} threadId={threadId} /> : null;
}

function Toggle({ document, sessions, threadId }: Side & { threadId: string }) {
  const [, { rev }] = useDoc(sessions, threadId);
  const { setOpen } = use(PaneOpen);
  return rev > 0 && <IconButton className="doc-toggle" size="medium" variant="tertiary" icon={document.icon} aria-label={`Open ${document.name}`} onClick={() => setOpen(true)} />;
}

/** The document beside the chat, from its first save on. */
export function DocPane({ document, sessions }: Side) {
  const threadId = useThreadList((s) => s.selectedThreadId);
  const { setOpen } = use(PaneOpen);
  useEffect(() => setOpen(false), [threadId, setOpen]);
  return threadId ? <Pane key={threadId} document={document} sessions={sessions} threadId={threadId} /> : null;
}

function Pane({ document, sessions, threadId }: Side & { threadId: string }) {
  const [session, { rev, data, canUndo, canRedo, notice }] = useDoc(sessions, threadId);
  const { open, setOpen } = use(PaneOpen);
  useEffect(() => { if (rev) docInHost({ threadId, rev }); }, [threadId, rev]);
  if (!rev) return null;
  const View = document.view;
  return (
    <section className="doc-pane" data-open={open || undefined} aria-label={document.name}>
      <header>
        <IconButton size="small" variant="tertiary" icon={<Undo2 size="1em" />} aria-label="Undo" disabled={!canUndo} onClick={session.undo} />
        <IconButton size="small" variant="tertiary" icon={<Redo2 size="1em" />} aria-label="Redo" disabled={!canRedo} onClick={session.redo} />
        <IconButton className="doc-close" size="small" variant="tertiary" icon={<X size="1em" />} aria-label="Back to the chat" onClick={() => setOpen(false)} />
      </header>
      {notice && (
        <p className="doc-notice" role="status">
          {notice === "replaced" ? "A newer version replaced yours. Undo brings yours back." : "Your last change is not saved."}
          {notice === "unsaved" && <button type="button" onClick={session.retry}>Try again</button>}
        </p>
      )}
      <div className="doc-view">
        <View data={data} change={session.change} />
      </div>
    </section>
  );
}
