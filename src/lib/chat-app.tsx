"use client";

import { AgentInterface, IconButton, ToolLabelsProvider, useThread } from "@openuidev/react-ui";
import { ThemeProvider } from "@openuidev/intelligent-ui-library";
import type { ActionEvent, Library } from "@openuidev/react-lang";
import { X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type ComponentProps, type ReactNode } from "react";
import { runLibraryAction } from "./actions";
import { withBase } from "./base-path";
import type { ChatBackend } from "./chat-backend";
import { chatInterface } from "./chat-interface";
import { localChatStorage, SaveMessages } from "./chat-storage";
import { webUrl } from "./components/style";
import { actInHost, closeInHost, connectHost, hostState } from "./host";
import { MediaProvider } from "./media";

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

export type AppOptions = {
  /** Keeps this app's saved threads apart from the others'. Changing it hides them. */
  id: string;
  name: string;
  /** Its question on the empty page. */
  welcome: string;
  library: Library;
  backend: ChatBackend;
  starters: ComponentProps<typeof AgentInterface>["starters"];
  toolLabels?: ComponentProps<typeof ToolLabelsProvider>["labels"];
  /** Shown under the chat. */
  notice?: ReactNode;
};

/** One app, defined once per page load; <Chat> shows it. */
export function defineApp({ backend, ...app }: AppOptions) {
  const storage = backend.storage ?? (typeof window === "undefined" ? undefined : localChatStorage(app.id));
  return { ...app, storage, media: backend.media ?? null, chat: chatInterface(backend.llm, app.library) };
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
  // The library reads its mode from its own ThemeProvider, not from AgentInterface's theme.
  return (
    <ThemeProvider mode={theme}>
      <MediaProvider value={app.media}>
        <ToolLabelsProvider labels={app.toolLabels ?? {}}>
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
              {closable && (
                <AgentInterface.MobileHeader
                  actions={<IconButton size="medium" variant="tertiary" icon={<X size="1em" />} aria-label="Close chat" onClick={closeInHost} />}
                />
              )}
              <AgentInterface.ThreadHeader showChatTitle={false} />
              <AgentInterface.Welcome
                image={<img src={withBase("/shiro-woodworker.svg")} alt="" className="welcome-mascot" />}
                title={app.welcome}
                starterVariant="card"
                glowAnimation
              />
              <HostMessages />
              {app.storage?.saveMessages && <SaveMessages save={app.storage.saveMessages} />}
            </AgentInterface>
            {app.notice}
          </div>
        </ToolLabelsProvider>
      </MediaProvider>
    </ThemeProvider>
  );
}
