import { fetchLLM, type ChatLLM, type ChatStorage, type Message } from "@openuidev/react-ui";
import type { ChatFormat } from "./chat-format";
import { hostFetch } from "./host";
import type { MediaSource } from "./media";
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
  /** Photos and street routes; without it, photos stay blank and routes are straight lines. */
  media?: MediaSource;
}

export type HttpBackendOptions = Omit<ChatBackend, "llm"> & {
  /** Receives POST { threadId, runId, messages, doc? } and streams the answer. */
  url: string;
  format: ChatFormat;
  headers?: Record<string, string>;
};

/** Embedded, requests also carry the host page's token. Give restStorage the same `fetch: hostFetch`. */
export function httpBackend({ url, format, headers, ...rest }: HttpBackendOptions): ChatBackend {
  const llm = (body?: Record<string, unknown>) =>
    fetchLLM({ url, headers, body, fetch: hostFetch, streamAdapter: format.stream, messageFormat: format.messages });
  return { ...rest, llm: { streamProtocol: format.stream, send: ({ doc, ...params }) => llm(doc && { doc }).send(params) } };
}
