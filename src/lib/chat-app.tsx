"use client";

import { AgentInterface, IconButton, ToolLabelsProvider, useThread } from "@openuidev/react-ui";
import { ThemeProvider } from "@openuidev/intelligent-ui-library";
import type { ActionEvent, Library } from "@openuidev/react-lang";
import { X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type ComponentProps, type ReactNode } from "react";
import { runLibraryAction } from "./actions";
import { withBase } from "./base-path";
import type { ChatBackend } from "./chat-backend";
import { docAnswer, DocPane, DocPaneProvider, docSessions, DocToggle, withDocument, type AppDocument } from "./chat-doc";
import { chatInterface } from "./chat-interface";
import { localChatStorage, localDocs, SaveMessages } from "./chat-storage";
import { webUrl } from "./components/style";
import { actInHost, closeInHost, connectHost, hostState } from "./host";
import { MediaProvider } from "./media";
import { SAVE_DOC } from "./shared-doc";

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
  /** Its question on the empty page. */
  welcome: string;
  library: Library;
  /** What the user and the model work on together, shown beside the chat. The library needs documentFunctions. */
  document?: AppDocument<T>;
  backend: ChatBackend;
  starters: ComponentProps<typeof AgentInterface>["starters"];
  toolLabels?: ComponentProps<typeof ToolLabelsProvider>["labels"];
  /** Shown under the chat. */
  notice?: ReactNode;
};

const docLabels = { [SAVE_DOC]: { running: "正在更新", done: "已更新", failed: "更新失败" } };

/** One app, defined once per page load; <Chat> shows it. */
export function defineApp<T>({ backend, document, ...app }: AppOptions<T>) {
  const storage = backend.storage ?? (typeof window === "undefined" ? undefined : localChatStorage(app.id));
  const shared = { ...app, storage, media: backend.media ?? null };
  if (!document) return { ...shared, chat: chatInterface(backend.llm, app.library), doc: null };
  // The view takes the T that this app's own schema checked.
  const doc = { document: document as unknown as AppDocument, sessions: docSessions(document, backend.docs ?? localDocs(app.id)) };
  const { llm, components } = chatInterface(withDocument(backend.llm, doc.sessions), app.library);
  const AssistantMessage = docAnswer({ ...doc, library: app.library, onAction });
  return { ...shared, toolLabels: { ...docLabels, ...app.toolLabels }, chat: { llm, components: { ...components, AssistantMessage } }, doc };
}

// The chat sends @ToAssistant and opens @OpenUrl itself; every other action,
// such as the library's @CopyToClipboard, reaches onAction. What the library
// does not know either is for the page the chat is embedded in.
function onAction(event: ActionEvent) {
  if (!runLibraryAction(event)) actInHost({ name: event.type, params: event.params });
}

/** Sends what the host page says for the user, one at a time and after the answer in progress. */
function HostMessages() {
  const processMessage = useThread((s) => s.processMessage);
  const isRunning = useThread((s) => s.isRunning);
  const [waiting, setWaiting] = useState<string[]>([]);
  const sending = useRef(false);
  useEffect(() => connectHost((text) => setWaiting((list) => [...list, text])), []);
  useEffect(() => {
    if (isRunning || sending.current || !waiting.length) return;
    sending.current = true; // a message sent during an answer would be dropped
    void processMessage({ role: "user", content: waiting[0] }).finally(() => {
      sending.current = false;
      setWaiting((list) => list.slice(1));
    });
  }, [isRunning, waiting, processMessage]);
  return null;
}

export function Chat({ app }: { app: ReturnType<typeof defineApp> }) {
  const { theme, closable } = useSyncExternalStore(hostState.subscribe, hostState.read, hostState.readOnServer);
  const toggle = app.doc && <DocToggle {...app.doc} />;
  // The library reads its mode from its own ThemeProvider, not from AgentInterface's theme.
  return (
    <ThemeProvider mode={theme}>
      <MediaProvider value={app.media}>
        <ToolLabelsProvider labels={app.toolLabels ?? {}}>
          <DocPaneProvider>
            <div className="chat-shell">
              <AgentInterface
                {...app.chat}
                storage={app.storage}
                componentLibrary={app.library}
                onAction={onAction}
                agentName={app.name}
                logoUrl={withBase("/shiro-face.svg")}
                theme={{ mode: theme }}
                starters={app.starters}
              >
                {(closable || toggle) && (
                  <AgentInterface.MobileHeader
                    actions={
                      <>
                        {toggle}
                        {closable && <IconButton size="medium" variant="tertiary" icon={<X size="1em" />} aria-label="Close chat" onClick={closeInHost} />}
                      </>
                    }
                  />
                )}
                <AgentInterface.ThreadHeader showChatTitle={false} end={toggle} />
                <AgentInterface.Welcome
                  image={<img src={withBase("/shiro-woodworker.svg")} alt="" className="welcome-mascot" />}
                  title={app.welcome}
                  starterVariant="card"
                  glowAnimation
                />
                <HostMessages />
                {app.doc && <DocPane {...app.doc} />}
                {app.storage?.saveMessages && <SaveMessages save={app.storage.saveMessages} />}
              </AgentInterface>
              {app.notice}
            </div>
          </DocPaneProvider>
        </ToolLabelsProvider>
      </MediaProvider>
    </ThemeProvider>
  );
}
