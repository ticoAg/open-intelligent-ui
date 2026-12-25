"use client";

import { useThread, useThreadList, type AssistantMessage, type Message, type UserMessage } from "@openuidev/react-ui";
import { BuiltinActionType, buildMessage, parseMessage, Renderer, type ActionEvent, type Library } from "@openuidev/react-lang";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { runLibraryAction } from "./actions";
import { proseOf } from "./answer-preview";
import { ThreadIdContext } from "./chat-context";
import { AskContext } from "./follow-ups";
import { actInHost, hostState } from "./host";
import { sameData, type DocSession } from "./shared-doc";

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

/** The program and the variables saved with it, also in the XML that older versions of the chat saved. */
export function readAnswer(raw: string, streaming: boolean) {
  const parsed = parseMessage(raw, { streaming });
  let { content, context } = parsed;
  if (!raw.includes("]]>openui:")) {
    const saved = /<context>([\s\S]*)<\/context>\s*$/.exec(content);
    if (saved) {
      content = content.slice(0, saved.index).trimEnd();
      try { context = JSON.parse(saved[1]!); } catch {}
    }
    content = /^<content[^>]*>([\s\S]*)<\/content>\s*$/.exec(content)?.[1] ?? content;
  }
  const state: unknown = Array.isArray(context) ? context[0] : context;
  return { content, attributes: parsed.attributes, state: (state && typeof state === "object" ? state : {}) as Record<string, unknown> };
}

/** What to render: the program, or the text of a model that answered in Markdown instead. */
export function asProgram(content: string, streaming = false): string {
  const text = proseOf(content);
  if (text === null) return content;
  // Left open while it streams, so that each step only adds to the one before, as in a program.
  const start = `root = Col([Markdown(${JSON.stringify(text).slice(0, -1)}`;
  return streaming ? start : `${start}")])`;
}

export const useReadOnly = () => useSyncExternalStore(hostState.subscribe, hostState.read, hostState.readOnServer).readOnly;

/** Whether nothing has been said since the message. */
function isLast(messages: Message[], id: string) {
  const at = messages.findIndex((m) => m.id === id);
  return at >= 0 && !messages.slice(at + 1).some((m) => m.role === "user" || (m.role === "assistant" && !!m.content));
}

const noDoc = { subscribe: () => () => {}, read: () => null };

type ProgramProps = { message: AssistantMessage | UserMessage; isStreaming: boolean; library: Library; session: DocSession | null };

/**
 * Renders a message's OpenUI Lang. It stands in for the chat's own component,
 * which saves every $variable into the message: the shared document, $doc,
 * must stay out of it, or an old answer would put its old document over the
 * current one.
 */
export function Program({ message, isStreaming, library, session }: ProgramProps) {
  const processMessage = useThread((s) => s.processMessage);
  const updateMessage = useThread((s) => s.updateMessage);
  const readOnly = useReadOnly();
  const threadId = useThreadList((s) => s.selectedThreadId);
  const latest = useThread((s) => isLast(s.messages, message.id));
  const isRunning = useThread((s) => s.isRunning);
  // A message sent during an answer would be dropped.
  const ask = useMemo(
    () => (latest && !isRunning && !readOnly ? (question: string) => void processMessage({ role: "user", content: question }) : null),
    [latest, isRunning, readOnly, processMessage],
  );
  const [refused, setRefused] = useState(0);
  const raw = typeof message.content === "string" ? message.content : "";
  const { content, attributes, state: own } = useMemo(() => readAnswer(raw, isStreaming), [raw, isStreaming]);

  useEffect(() => void session?.open(), [session]);
  const { subscribe, read } = session ?? noDoc;
  const doc = useSyncExternalStore(subscribe, read, read)?.data;
  const initialState = useMemo(() => (session ? { ...own, $doc: doc } : own), [session, own, doc]);

  // The renderer reports all its variables on any change. Only a $doc other than
  // the one it was given is an edit; it may still hold the one before that.
  const given = useRef<unknown>(undefined);
  useEffect(() => { given.current = doc; }, [doc]);

  const onStateUpdate = useCallback((state: Record<string, unknown>) => {
    const rest = { ...state };
    if (session) {
      delete rest.$doc;
      if (state.$doc !== undefined && !sameData(state.$doc, given.current)) {
        given.current = state.$doc;
        if (readOnly || !session.change(state.$doc)) setRefused((n) => n + 1); // start over from the valid document
      }
    }
    if (sameData(rest, own)) return;
    updateMessage({ ...message, content: buildMessage({ content, attributes, context: Object.keys(rest).length ? [rest] : undefined }) });
  }, [session, readOnly, own, updateMessage, message, content, attributes]);

  // Library actions, such as @CopyToClipboard, run here. One the library does
  // not know is for the page the chat is embedded in.
  const act = useCallback((event: ActionEvent) => {
    const url = event.params?.url;
    if (event.type === BuiltinActionType.OpenUrl) { if (typeof url === "string") window.open(url, "_blank"); }
    else if (event.type === BuiltinActionType.ContinueConversation) { if (!readOnly) void processMessage({ role: "user", content: actionMessage(event) }); }
    else if (!runLibraryAction(event) && !readOnly) actInHost({ name: event.type, params: event.params });
  }, [processMessage, readOnly]);

  return content && (
    <ThreadIdContext value={threadId}>
      <AskContext value={ask}>
        <Renderer key={refused} response={asProgram(content, isStreaming)} library={library} isStreaming={isStreaming} initialState={initialState} onStateUpdate={onStateUpdate} onAction={act} />
      </AskContext>
    </ThreadIdContext>
  );
}

type AnswerParts = { library: Library; sessions?: (threadId: string) => DocSession; /** Below an answer. */ after?: (messages: Message[], id: string) => ReactNode };

export function answerMessage({ library, sessions, after }: AnswerParts) {
  return function Answer({ message, isStreaming = false }: { message: AssistantMessage; isStreaming?: boolean }) {
    const threadId = useThreadList((s) => s.selectedThreadId);
    if (!threadId || !message.content) return null;
    return (
      <div className="openui-shell-thread-message-assistant openui-shell-thread-message-assistant--without-logo">
        <div className="openui-shell-thread-message-assistant__content">
          <Program message={message} isStreaming={isStreaming} library={library} session={sessions?.(threadId) ?? null} />
          {after && <After id={message.id} render={after} />}
        </div>
      </div>
    );
  };
}

function After({ id, render }: { id: string; render: NonNullable<AnswerParts["after"]> }) {
  return render(useThread((s) => s.messages), id);
}
