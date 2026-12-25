import type { Message, UserMessage } from "@openuidev/react-ui";
import { parseMessage } from "@openuidev/lang-core";
import { withoutPreviews } from "./answer-preview";
import { replyContent, type IncomingMessage, type Sender } from "./reply-content";

// Messages that no question asked for: a person who takes over from the model,
// or a notice from the application. They arrive on their own stream.

/** Who has taken over from the model; null when nobody has. */
export type Handling = { handledBy: Sender | null };
/** "changed": something else happened, or messages may have been missed; the history is loaded again. */
export type ReplyEvent = IncomingMessage | Handling | "changed";
/** Calls on for what arrives in the thread until the returned function is called. */
export type Subscribe = (threadId: string, on: (event: ReplyEvent) => void) => () => void;

// The chat joins assistant messages that follow each other into one turn and
// shows only the last, so a reply would hide the answer before it. Inside the
// chat a reply is a message of its own, a user message with this name; on the
// wire it is an assistant message whose content says who sent it.
const REPLY = "reply";
// Two answers can follow each other too, when the backend adds one of its own.
// Between them goes a user message with this name, which shows nothing and is
// never sent or saved.
const NEXT = "next";

export const toReply = (message: IncomingMessage): UserMessage => ({ id: message.id, role: "user", name: REPLY, content: replyContent(message) });
export const isReply = (message: Message) => message.role === "user" && message.name === REPLY;

export function readReply(message: Message) {
  const { content, attributes } = parseMessage(typeof message.content === "string" ? message.content : "");
  return { content, format: attributes.format === "openui" ? "openui" : "text", sender: { name: attributes.sender ?? "", avatar: attributes.avatar } };
}

export const isBreak = (message: Message) => message.role === "user" && message.name === NEXT;

/** The messages with each answer in a turn of its own. The same array when they already are. */
export function apart(messages: Message[]): Message[] {
  let answered = false; // since the last question, by a message with no calls
  let changed = false;
  const next = messages.flatMap((message): Message[] => {
    if (message.role === "tool") return [message];
    if (message.role !== "assistant") {
      answered = false;
      return [message];
    }
    const calls = !!message.toolCalls?.length;
    if (!calls && !message.content) return [message];
    const follows = answered;
    answered = !calls; // calls go on to more of the same turn
    if (!follows) return [message];
    changed = true;
    return [{ id: `${message.id}-next`, role: "user", name: NEXT, content: "" }, message];
  });
  return changed ? next : messages;
}

export const outgoing = (messages: Message[]): Message[] =>
  messages.filter((m) => !isBreak(m)).map((m) => (isReply(m) ? { id: m.id, role: "assistant", content: m.content as string } : m));

export const incoming = (messages: Message[]): Message[] =>
  apart(
    messages.map((m) =>
      m.role === "assistant" && m.content?.startsWith("]]>openui:content?") && parseMessage(m.content).attributes.sender
        ? { id: m.id, role: "user", name: REPLY, content: m.content }
        : m,
    ),
  );

/** What a message says, without the parts that only this page adds: preview lines and what the user typed or ticked in it. */
function saying(message: Message): string {
  if (isBreak(message)) return message.id;
  const calls = message.role === "assistant" ? (message.toolCalls ?? []).map((call) => call.id) : [];
  const { content } = message;
  return JSON.stringify([message.role, typeof content === "string" ? withoutPreviews(parseMessage(content).content).trim() : content ?? "", calls]);
}

/** The history as loaded, but with the messages already on the page where they say the same: they carry the reasoning and the user's input. */
export function mergeHistory(shown: Message[], loaded: Message[]): Message[] {
  const left = shown.map((message) => ({ message, says: saying(message) }));
  return loaded.map((message) => {
    const says = saying(message);
    const at = left.findIndex((kept) => kept.says === says);
    return at < 0 ? message : left.splice(at, 1)[0]!.message;
  });
}

const SILENCE = 60_000;
const RETRY = [1_000, 2_000, 5_000, 15_000];

function readEvent(type: string, data: string): ReplyEvent | null {
  if (type === "changed") return "changed";
  if ((type !== "message" && type !== "status") || !data) return null;
  try {
    if (type === "status") {
      const { handledBy } = JSON.parse(data) as Partial<Handling>;
      if (handledBy === null || typeof handledBy?.name === "string") return { handledBy };
    } else {
      const event = JSON.parse(data) as Partial<IncomingMessage> | null;
      if (typeof event?.id === "string" && typeof event.content === "string" && typeof event.sender?.name === "string") return event as IncomingMessage;
    }
  } catch {}
  console.error("Not an event the chat can show:", data.slice(0, 200));
  return null;
}

/**
 * Server-sent events over fetch, which unlike EventSource can carry a token.
 * Connects again when the connection ends or goes silent, and then says
 * "changed", as messages may have been missed in between.
 */
export function subscribeTo(url: string, send: typeof fetch, on: (event: ReplyEvent) => void, headers?: Record<string, string>): () => void {
  const stop = new AbortController();
  let lastId = "";

  /** Reads until the connection ends. False: the server wants no further attempt. */
  async function connect(again: boolean, connected: () => void): Promise<boolean> {
    const attempt = new AbortController();
    const abort = () => attempt.abort();
    stop.signal.addEventListener("abort", abort);
    let silent = setTimeout(abort, SILENCE);
    try {
      const response = await send(url, { headers: { ...headers, Accept: "text/event-stream", ...(lastId ? { "Last-Event-ID": lastId } : {}) }, signal: attempt.signal });
      const { status, body } = response;
      if (status === 204) return false;
      if (!response.ok || !body) {
        if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
          console.error(`No replies from ${url}: ${status}`);
          return false;
        }
        throw new Error(String(status));
      }
      connected();
      if (again) on("changed");
      const reader = body.pipeThrough(new TextDecoderStream() as ReadableWritablePair<string, Uint8Array>).getReader();
      let rest = "", type = "message", data = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return true;
        clearTimeout(silent);
        silent = setTimeout(abort, SILENCE);
        const lines = (rest + value).split(/\r?\n/);
        rest = lines.pop()!;
        for (const line of lines) {
          if (!line) {
            const event = readEvent(type, data);
            if (event && !stop.signal.aborted) on(event);
            type = "message";
            data = "";
          } else if (line.startsWith("data:")) data += (data && "\n") + line.slice(5).replace(/^ /, "");
          else if (line.startsWith("event:")) type = line.slice(6).trim();
          else if (line.startsWith("id:")) lastId = line.slice(3).trim();
        }
      }
    } finally {
      clearTimeout(silent);
      stop.signal.removeEventListener("abort", abort);
    }
  }

  void (async () => {
    let failures = 0;
    for (let again = false; !stop.signal.aborted; again = true) {
      try {
        if (!(await connect(again, () => { failures = 0; }))) return;
      } catch {
        // Offline, or the server is restarting.
      }
      if (stop.signal.aborted) return;
      const delay = RETRY[Math.min(failures++, RETRY.length - 1)]!;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, delay);
        stop.signal.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
      });
    }
  })();
  return () => stop.abort();
}
