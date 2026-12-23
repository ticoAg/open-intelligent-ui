"use client";

import { AgentInterface, ToolLabelsProvider } from "@openuidev/react-ui";
import { ThemeProvider } from "@openuidev/intelligent-ui-library";
import type { ActionEvent, Library } from "@openuidev/react-lang";
import type { ComponentProps, ReactNode } from "react";
import { runLibraryAction } from "./actions";
import { withBase } from "./base-path";
import type { ChatBackend } from "./chat-backend";
import { chatInterface } from "./chat-interface";
import { localChatStorage, SaveMessages } from "./chat-storage";
import { webUrl } from "./components/style";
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
// such as the library's @CopyToClipboard, reaches onAction.
function onAction(event: ActionEvent) {
  void runLibraryAction(event);
}

export function Chat({ app }: { app: ReturnType<typeof defineApp> }) {
  // The library reads its mode from its own ThemeProvider, not from AgentInterface's theme.
  return (
    <ThemeProvider mode="light">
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
              theme={{ mode: "light" }}
              starters={app.starters}
            >
              <AgentInterface.ThreadHeader showChatTitle={false} />
              <AgentInterface.Welcome
                image={<img src={withBase("/shiro-woodworker.svg")} alt="" className="welcome-mascot" />}
                title={app.welcome}
                starterVariant="card"
                glowAnimation
              />
              {app.storage?.saveMessages && <SaveMessages save={app.storage.saveMessages} />}
            </AgentInterface>
            {app.notice}
          </div>
        </ToolLabelsProvider>
      </MediaProvider>
    </ThemeProvider>
  );
}
