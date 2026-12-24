import { signedFetch } from "./signed-fetch";

// The chat's side of public/loader.js. The loader opens the page with ?embed;
// opened on its own (H5, a link), the page has no host and nothing here runs.

const VERSION = 1;
const ANSWER_IN = 10_000;

type HostState = {
  theme: "light" | "dark";
  closable: boolean;
  /** The conversation to open. */
  thread: string | null;
  /** Someone else looks at the user's chat: nothing can be sent or changed. The server must not allow it either. */
  readOnly: boolean;
  /** The reader's language, e.g. "zh-CN", for the app's words. */
  locale: string | null;
};
type FromHost =
  | { type: "say"; text: string }
  | { type: "context"; value: unknown }
  | { type: "closable"; value: boolean }
  | { type: "token"; id: number; token?: string | null; failed?: boolean };
export type HostAction = { name: string; params: unknown };

export const embedded = typeof window !== "undefined" && window.parent !== window && new URLSearchParams(window.location.search).has("embed");

/**
 * Sites that may hold the chat. A host can speak for the user and pays with this
 * deployment's model credit, so only the chat's own origin may unless listed.
 */
export function mayEmbed(origin: string, own: string, list: readonly string[] = []) {
  const listed = list.map((entry) => entry.trim().replace(/\/+$/, ""));
  return origin === own || listed.includes("*") || (origin !== "null" && listed.includes(origin));
}

const initial: HostState = { theme: "light", closable: false, thread: null, readOnly: false, locale: null };

/** On its own the page has no host to tell it: ?thread=<id> opens a conversation, &readonly only to look at, &locale=zh-CN picks the words. */
export function stateIn(search: string): HostState {
  const params = new URLSearchParams(search);
  return { ...initial, thread: params.get("thread") || null, readOnly: params.has("readonly"), locale: params.get("locale") || null };
}

let state = typeof window === "undefined" || embedded ? initial : stateIn(window.location.search);
const listeners = new Set<() => void>();
function changed() {
  for (const notify of listeners) notify();
}
function setState(next: Partial<HostState>) {
  state = { ...state, ...next };
  changed();
}
export const hostState = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  read: () => state,
  readOnServer: () => initial,
};

let context: unknown;
/** What the host page says the user is looking at, as AG-UI context entries. */
export const hostContext = () => (context == null ? [] : [{ description: "The page the user is looking at", value: JSON.stringify(context) }]);

// What the host page said for the user and the chat has not sent yet. It waits
// here, not in a component: a narrow chat mounts its components twice, and the
// first ones may already have heard it.
let said: readonly string[] = [];
let sending = false;
let linked = false; // the components mounted now have their channel to the host
const nothing: readonly string[] = [];
/** For useSyncExternalStore with hostState.subscribe: a new list each time there may be something to send. */
export const saidByHost = { read: () => said, readOnServer: () => nothing };
function keep(list: readonly string[]) {
  said = [...list];
  changed();
}

/** Sends the message that has waited longest, unless one is being sent or the channel is not there yet. */
export function sendSaid(send: (text: string) => Promise<unknown>) {
  const [text, ...rest] = said;
  if (text === undefined || sending || !linked) return;
  sending = true;
  keep(rest);
  void send(text).finally(() => {
    sending = false;
    keep(said);
  });
}

let port: MessagePort | undefined;
let connected = () => {};
const connection = new Promise<void>((resolve) => { connected = resolve; });
const asked = new Map<number, { resolve(token: string | null): void; reject(error: Error): void }>();
let lastId = 0;

/** Tells the host the chat is up, and takes what the host says for the user. */
export function connectHost(origins?: readonly string[]): (() => void) | undefined {
  if (!embedded) return;
  linked = false; // until the answer to "ready": the loader closes a channel it replaces
  function onPort({ data }: MessageEvent<FromHost>) {
    if (data.type === "say") keep([...said, data.text]);
    if (data.type === "context") context = data.value;
    if (data.type === "closable") setState({ closable: data.value });
    if (data.type === "token") {
      if (data.failed) asked.get(data.id)?.reject(new Error("Could not sign in."));
      else asked.get(data.id)?.resolve(data.token ?? null);
      asked.delete(data.id);
    }
  }
  function onWindow({ source, origin, data, ports }: MessageEvent) {
    if (source !== window.parent || data?.type !== "oiu:init" || data.version !== VERSION || !ports[0]) return;
    if (!mayEmbed(origin, window.location.origin, origins)) {
      window.parent.postMessage({ type: "oiu:refused" }, origin === "null" ? "*" : origin);
      return;
    }
    port = ports[0];
    port.onmessage = onPort;
    port.postMessage({ type: "hello" });
    // On a phone the chat mounts twice and the loader replaces the channel: ask again what the old one lost.
    for (const id of asked.keys()) port.postMessage({ type: "token", id });
    setState({
      theme: data.theme === "dark" ? "dark" : "light",
      closable: data.closable === true,
      thread: typeof data.thread === "string" && data.thread ? data.thread : null,
      readOnly: data.readOnly === true,
      locale: typeof data.locale === "string" && data.locale ? data.locale : null,
    });
    linked = true;
    keep(said);
    connected();
  }
  // Escape closes the panel, unless something here had a use for it: a menu or a
  // dialog, or text that is being composed, which Safari tells only by 229.
  function onKey(event: KeyboardEvent) {
    if (event.key === "Escape" && !event.defaultPrevented && !event.isComposing && event.keyCode !== 229) closeInHost();
  }
  window.addEventListener("keydown", onKey);
  window.addEventListener("message", onWindow);
  window.parent.postMessage({ type: "oiu:ready", version: VERSION }, "*");
  return () => {
    linked = false;
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("message", onWindow);
  };
}

export const closeInHost = () => port?.postMessage({ type: "close" });
export const docInHost = (doc: { threadId: string; rev: number }) => port?.postMessage({ type: "doc", doc });
export const replyInHost = (message: { threadId: string; id: string }) => port?.postMessage({ type: "message", message });
/** For the host's analytics. What was said stays here. */
export const sentInHost = (sent: { threadId: string; first: boolean }) => port?.postMessage({ type: "sent", sent });
/** The open conversation, null for a new one, so that the host can open it again. */
export const threadInHost = (threadId: string | null) => port?.postMessage({ type: "thread", threadId });
export const actInHost = (action: HostAction) => port?.postMessage({ type: "action", action });

async function askHost(): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Could not sign in.")), ANSWER_IN);
  });
  const id = ++lastId;
  const answer = connection.then(() => new Promise<string | null>((resolve, reject) => {
    asked.set(id, { resolve, reject });
    port?.postMessage({ type: "token", id });
  }));
  try {
    return await Promise.race([answer, late]);
  } finally {
    clearTimeout(timer);
    asked.delete(id);
  }
}

/** fetch, carrying the host page's token when the chat is embedded. */
export const hostFetch: typeof fetch = embedded ? signedFetch(askHost) : (...args) => fetch(...args);
