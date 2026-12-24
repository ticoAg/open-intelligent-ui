"use client";

import { AgentInterface, IconButton, ToolLabelsProvider, useThread, useThreadList, type UserMessage, type Theme } from "@openuidev/react-ui";
import { ThemeProvider } from "@openuidev/intelligent-ui-library";
import type { Library } from "@openuidev/react-lang";
import { SquarePen, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentProps, type CSSProperties, type ReactNode } from "react";
import { answerMessage } from "./chat-answer";
import type { ChatBackend } from "./chat-backend";
import { FetchContext } from "./chat-context";
import { DocPane, DocPaneProvider, docSessions, DocToggle, OpenDoc, withDocument, type AppDocument } from "./chat-doc";
import { chatInterface, withNotes } from "./chat-interface";
import { HandledBy, KeepAnswers, Replies, Reply, withReplies } from "./chat-replies";
import { localChatStorage, localDocs, SaveMessages } from "./chat-storage";
import { defaultTexts, TextsContext, type ChatTexts } from "./chat-texts";
import { webUrl } from "./components/style";
import { closeInHost, connectHost, hostFetch, hostState, saidByHost, sendSaid, threadInHost } from "./host";
import { MediaProvider } from "./media";
import { isBreak, isReply } from "./replies";
import type { Sender } from "./reply-content";
import { SAVE_DOC } from "./shared-doc";
import { useUpstreamTexts } from "./upstream-texts";
import "./chat.css";

// The chat opens @OpenUrl with a plain window.open of whatever URL the model wrote, and on
// openui.com this page shares its origin with the rest of the site. So only http(s) URLs open,
// in a new tab without an opener; a javascript: or data: URL does nothing.
if (typeof window !== "undefined") {
  const open = window.open.bind(window);
  window.open = (url?: string | URL) => {
    const safe = webUrl(String(url ?? ""));
    return safe ? open(safe, "_blank", "noopener,noreferrer") : null;
  };
}

export type AppOptions<T = unknown> = {
  /** Keeps this app's saved threads apart from the others'. Changing it hides them. */
  id: string;
  name: string;
  /** Its question on the empty page, and what stands above it. */
  welcome: string;
  image?: ReactNode;
  logoUrl?: string;
  library: Library;
  /** What the user and the model work on together, shown beside the chat. The library needs documentFunctions. */
  document?: AppDocument<T>;
  backend: ChatBackend;
  starters: ComponentProps<typeof AgentInterface>["starters"];
  toolLabels?: ComponentProps<typeof ToolLabelsProvider>["labels"];
  /** Tool calls open to their arguments and results. Only for readers who may see them. */
  toolDetails?: boolean;
  /** false: one conversation at a time, with no list of them. A new one can still be started. */
  threadList?: boolean;
  /** false: no way to delete a conversation, for a backend without that route. */
  deleteThreads?: boolean;
  /**
   * Brand colours and other values of the theme, by OpenUI's names, e.g.
   * { light: { interactiveAccentDefault: "#0a7d5a" } }. Without dark, dark mode takes the light values too.
   */
  theme?: { light?: Theme; dark?: Theme };
  /** The chat's own words, e.g. chineseTexts. */
  texts?: Partial<ChatTexts>;
  /** Sites besides the chat's own that may embed it, e.g. "https://shop.example.com"; "*" for any. */
  embedOrigins?: readonly string[];
  /** Shown under the chat. */
  notice?: ReactNode;
  /**
   * The words for the reader's language, such as "zh-CN", which the page around the chat
   * gives in mount({ locale }) and a link in ?locale=. What it leaves out stays as above.
   */
  localize?: (locale: string) => Partial<Words<T>>;
};

type Words<T> = Pick<AppOptions<T>, "name" | "welcome" | "starters" | "texts" | "toolLabels" | "notice">;

/** One app, defined once per page load; <Chat> shows it. */
export function defineApp<T>({ backend, document, ...app }: AppOptions<T>) {
  const { library } = app;
  const store = backend.storage ?? (typeof window === "undefined" ? undefined : localChatStorage(app.id));
  const save = store?.saveMessages;
  const storage = save ? { ...store, saveMessages: ((id, messages) => save(id, withNotes(messages).filter((message) => !isBreak(message)))) satisfies typeof save } : store;
  // The view takes the T that this app's own schema checked.
  const doc = document && { document: document as unknown as AppDocument, sessions: docSessions(document, backend.docs ?? localDocs(app.id)) };
  const { llm, components } = chatInterface(doc ? withDocument(backend.llm, doc.sessions) : backend.llm, library, { toolDetails: app.toolDetails });
  const { UserMessage: Question } = components;
  const words = (locale: string | null) => {
    const local = locale ? app.localize?.(locale) : undefined;
    const texts = { ...defaultTexts, ...app.texts, ...local?.texts };
    const saving = { running: texts.updating, done: texts.updated, failed: texts.updateFailed };
    return { ...app, ...local, texts, toolLabels: { [SAVE_DOC]: saving, ...app.toolLabels, ...local?.toolLabels } };
  };
  return {
    ...app,
    storage: storage && withReplies(storage),
    fetch: backend.fetch ?? hostFetch,
    media: backend.media ?? null,
    subscribe: backend.subscribe,
    words,
    chat: {
      llm,
      components: {
        ...components,
        UserMessage: ({ message }: { message: UserMessage }) =>
          isReply(message) ? <Reply message={message} library={library} sessions={doc?.sessions} /> : <Question message={message} />,
        AssistantMessage: answerMessage({
          library,
          sessions: doc?.sessions,
          after: doc && ((messages, id) => <OpenDoc document={doc.document} messages={messages} id={id} />),
        }),
      },
    },
    doc,
  };
}

/** restStorage says the status in its message; another store can set `status`. */
const isMissing = (error: Error | null) => !!error && ((error as Error & { status?: number }).status === 404 || /failed: 404\b/.test(error.message));

/** Opens the conversation that the host page, or the address, names; a new one when it is gone. */
function OpenThread({ id, onOpen }: { id: string; onOpen: (id: string) => void }) {
  const selectThread = useThreadList((s) => s.selectThread);
  const switchToNewThread = useThreadList((s) => s.switchToNewThread);
  const selected = useThreadList((s) => s.selectedThreadId);
  const loading = useThread((s) => s.isLoadingMessages);
  const error = useThread((s) => s.threadError);
  const [asked, setAsked] = useState<string>();
  useEffect(() => {
    selectThread(id);
    setAsked(id);
  }, [selectThread, id]);
  const done = useRef<string>(undefined);
  useEffect(() => {
    if (asked !== id || loading || done.current === id) return;
    done.current = id;
    if (selected === id && isMissing(error)) {
      switchToNewThread();
      threadInHost(null);
    }
    onOpen(id);
  }, [asked, id, loading, selected, error, switchToNewThread, onOpen]);
  return null;
}

/** Tells the host page which conversation is open, once the one it named has been. */
function ReportThread({ ready, reported }: { ready: boolean; reported: { current: string | null } }) {
  const selected = useThreadList((s) => s.selectedThreadId);
  useEffect(() => {
    if (!ready || selected === reported.current) return;
    reported.current = selected;
    threadInHost(selected);
  }, [ready, selected, reported]);
  return null;
}

function NewThread({ label }: { label: string }) {
  const switchToNewThread = useThreadList((s) => s.switchToNewThread);
  return <IconButton size="medium" variant="tertiary" icon={<SquarePen size="1em" />} aria-label={label} onClick={switchToNewThread} />;
}

/** The empty page has an input of its own, which takes no placeholder. */
function WelcomePlaceholder({ text }: { text: string }) {
  const empty = useThread((s) => !s.messages.length && !s.isLoadingMessages);
  useEffect(() => {
    if (empty) document.querySelector(".openui-agent-desktop-welcome-composer__input")?.setAttribute("placeholder", text);
  }, [empty, text]);
  return null;
}

/**
 * Sends what the host page says for the user, one at a time and after the answer
 * in progress. Not ready: the conversation the page names is still being opened,
 * and a message sent now would start another one.
 */
function HostMessages({ readOnly, ready, origins }: { readOnly: boolean; ready: boolean; origins?: readonly string[] }) {
  const processMessage = useThread((s) => s.processMessage);
  const busy = useThread((s) => s.isRunning || s.isLoadingMessages);
  const waiting = useSyncExternalStore(hostState.subscribe, saidByHost.read, saidByHost.readOnServer);
  useEffect(() => connectHost(origins), [origins]);
  useEffect(() => {
    if (readOnly || busy || !ready) return; // a message sent during an answer would be dropped
    sendSaid((content) => processMessage({ role: "user", content }));
  }, [readOnly, busy, ready, waiting, processMessage]);
  return null;
}

export function Chat({ app }: { app: ReturnType<typeof defineApp> }) {
  const { theme, closable, thread, readOnly, locale } = useSyncExternalStore(hostState.subscribe, hostState.read, hostState.readOnServer);
  const words = useMemo(() => app.words(locale), [app, locale]);
  const { texts } = words;
  useUpstreamTexts(texts);
  const toggle = app.doc && <DocToggle {...app.doc} />;
  const [handledBy, setHandledBy] = useState<Sender | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  // What must outlive the components inside AgentInterface, which a change between the wide and the narrow layout mounts anew.
  const reported = useRef<string | null>(null);
  const followed = useRef<string>(undefined);
  const ready = !thread || opened === thread;
  const single = app.threadList === false;
  // The library reads its mode from its own ThemeProvider, not from AgentInterface's theme.
  return (
    <TextsContext value={texts}>
      <ThemeProvider mode={theme} lightTheme={app.theme?.light} darkTheme={app.theme?.dark}>
        <MediaProvider value={app.media}>
          <FetchContext value={app.fetch}>
          <ToolLabelsProvider labels={words.toolLabels}>
            <DocPaneProvider>
              <div className="chat-shell" lang={locale ?? undefined} data-readonly={readOnly || undefined} data-single={single || undefined} data-keep={app.deleteThreads === false || undefined} style={{ "--text-new-chat": JSON.stringify(texts.newChat), "--text-threads": JSON.stringify(texts.threads) } as CSSProperties}>
                {handledBy && <HandledBy sender={handledBy} />}
                <AgentInterface
                  {...app.chat}
                  storage={app.storage}
                  agentName={words.name}
                  logoUrl={app.logoUrl}
                  theme={{ mode: theme, lightTheme: app.theme?.light, darkTheme: app.theme?.dark }}
                  starters={words.starters}
                >
                  {(closable || toggle) && (
                    <AgentInterface.MobileHeader
                      actions={
                        <>
                          {toggle}
                          {closable && <IconButton size="medium" variant="tertiary" icon={<X size="1em" />} aria-label={texts.closeChat} onClick={closeInHost} />}
                        </>
                      }
                    />
                  )}
                  <AgentInterface.ThreadHeader
                    showChatTitle={false}
                    showChatActions={!readOnly && !single}
                    end={
                      single && !readOnly ? (
                        <>
                          {toggle}
                          <NewThread label={texts.newChat} />
                        </>
                      ) : (
                        toggle
                      )
                    }
                  />
                  <AgentInterface.Composer placeholder={texts.placeholder}>{readOnly ? <span /> : undefined}</AgentInterface.Composer>
                  {thread && !ready && <OpenThread id={thread} onOpen={setOpened} />}
                  <ReportThread ready={ready} reported={reported} />
                  <KeepAnswers />
                  {app.subscribe && <Replies subscribe={app.subscribe} storage={app.storage} onHandling={setHandledBy} followed={followed} />}
                  <AgentInterface.Welcome
                    image={app.image}
                    title={words.welcome}
                    starterVariant="card"
                    glowAnimation
                  />
                  <WelcomePlaceholder text={texts.placeholder} />
                  <HostMessages readOnly={readOnly} ready={ready} origins={app.embedOrigins} />
                  {app.doc && <DocPane {...app.doc} />}
                  {!readOnly && app.storage?.saveMessages && <SaveMessages save={app.storage.saveMessages} />}
                </AgentInterface>
                {words.notice}
              </div>
            </DocPaneProvider>
          </ToolLabelsProvider>
          </FetchContext>
        </MediaProvider>
      </ThemeProvider>
    </TextsContext>
  );
}
