import type { ChatLLM, ChatStorage, Message } from "@openuidev/react-ui";
import type { ChatFormat } from "./chat-format";
import { hostContext, hostFetch } from "./host";
import type { MediaSource } from "./media";
import { subscribeTo, type Subscribe } from "./replies";
import type { DocStore, SharedDoc } from "./shared-doc";

/** Where threads are kept. saveMessages is for a store the server does not fill itself. */
export type ThreadStore = ChatStorage & { saveMessages?(threadId: string, messages: Message[]): void };

/** A ChatLLM that is also told the shared document, if the app has one. */
export type BackendLLM = Omit<ChatLLM, "send"> & {
  send(params: Parameters<ChatLLM["send"]>[0] & { doc?: SharedDoc }): Promise<Response>;
};

/** Everything the chat needs from an application's server. Only llm is required. */
export interface ChatBackend {
  llm: BackendLLM;
  /** The browser's localStorage when absent. */
  storage?: ThreadStore;
  /** Shared documents; the browser's localStorage when absent. */
  docs?: DocStore;
  /** Messages that arrive on their own, such as a person's replies. Without it there are none. */
  subscribe?: Subscribe;
  /** How requests to the backend are sent, for components that send their own; hostFetch when absent. */
  fetch?: typeof fetch;
  /** Photos and street routes; without it, photos stay blank and routes are straight lines. */
  media?: MediaSource;
}

export type HttpBackendOptions = Omit<ChatBackend, "llm" | "subscribe"> & {
  /** Receives POST { threadId, runId, messages, context, doc? } and streams the answer; status 204 when none will come now. */
  url: string;
  format: ChatFormat;
  headers?: Record<string, string>;
  /** The address of a thread's replies, as server-sent events. */
  events?: (threadId: string) => string;
  /** hostFetch by default, which embedded carries the host page's token. For WebViews and links, sessionFetch. */
  fetch?: typeof fetch;
};

/** Give restStorage and restDocs the same fetch. */
export function httpBackend({ url, format, headers, events, fetch: send = hostFetch, ...rest }: HttpBackendOptions): ChatBackend {
  return {
    ...rest,
    fetch: send,
    llm: {
      streamProtocol: format.stream,
      send: ({ threadId, messages, signal, doc }) =>
        send(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...headers },
          // The names are those of AG-UI's RunAgentInput; doc is this chat's own.
          body: JSON.stringify({ threadId, runId: crypto.randomUUID(), messages: format.messages.toApi(messages), tools: [], context: hostContext(), ...(doc ? { doc } : {}) }),
          signal,
        }),
    },
    ...(events ? { subscribe: (threadId, on) => subscribeTo(events(threadId), send, on, headers) } : {}),
  };
}
