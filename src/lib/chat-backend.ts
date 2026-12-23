import { fetchLLM, type ChatLLM, type ChatStorage, type Message } from "@openuidev/react-ui";
import type { ChatFormat } from "./chat-format";
import { hostFetch } from "./host";
import type { MediaSource } from "./media";

/** Where threads are kept. saveMessages is for a store the server does not fill itself. */
export type ThreadStore = ChatStorage & { saveMessages?(threadId: string, messages: Message[]): void };

/** Everything the chat needs from an application's server. Only llm is required. */
export interface ChatBackend {
  llm: ChatLLM;
  /** The browser's localStorage when absent. */
  storage?: ThreadStore;
  /** Photos and street routes; without it, photos stay blank and routes are straight lines. */
  media?: MediaSource;
}

export type HttpBackendOptions = Omit<ChatBackend, "llm"> & {
  /** Receives POST { threadId, runId, messages } and streams the answer. */
  url: string;
  format: ChatFormat;
  headers?: Record<string, string>;
};

/** Embedded, requests also carry the host page's token. Give restStorage the same `fetch: hostFetch`. */
export function httpBackend({ url, format, headers, ...rest }: HttpBackendOptions): ChatBackend {
  return { ...rest, llm: fetchLLM({ url, headers, fetch: hostFetch, streamAdapter: format.stream, messageFormat: format.messages }) };
}
