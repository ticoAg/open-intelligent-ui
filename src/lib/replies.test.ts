import type { Message } from "@openuidev/react-ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openAIResponses } from "./chat-format";
import { apart, incoming, isBreak, isReply, mergeHistory, outgoing, readReply, subscribeTo, toReply, type ReplyEvent } from "./replies";

const mei = { name: "Mei <3 \"A&B\"", avatar: "https://example.com/a.png?x=1&y=2" };

describe("a person's reply", () => {
  it("goes out as an assistant message and comes back the same", () => {
    const reply = toReply({ id: "r", content: 'Hello\n"there"', sender: mei });
    const [sent] = outgoing([reply]);
    expect(sent).toMatchObject({ id: "r", role: "assistant" });
    expect(sent!.content).toContain("Mei");
    const [back] = incoming([sent!]);
    expect(back).toEqual(reply);
    expect(readReply(back!)).toEqual({ content: 'Hello\n"there"', format: "text", sender: mei });
  });

  it("is told apart from answers and questions", () => {
    const messages: Message[] = [
      { id: "1", role: "user", content: "hi" },
      { id: "2", role: "assistant", content: 'root = Text("hi")' },
      { id: "3", role: "assistant", content: ']]>openui:content\nroot = Text("hi")\n]]>openui:context\n[{"n":1}]' },
    ];
    expect(incoming(messages).some(isReply)).toBe(false);
    expect(outgoing(messages)).toEqual(messages);
    expect(outgoing(incoming(messages))).toEqual(messages);
  });
});

describe("answers that follow each other", () => {
  const item = (id: string, role: string, text: string) => ({ id, type: "message", role, content: [{ type: role === "user" ? "input_text" : "output_text", text }] });
  const call = { id: "fc", type: "function_call", call_id: "c", name: "find", arguments: "{}" };
  const output = { id: "fo", type: "function_call_output", call_id: "c", output: "found" };
  const load = (items: unknown[]) => incoming(openAIResponses.messages.fromApi(items as never));
  const turns = (messages: Message[]) => messages.map((m) => (isBreak(m) ? "|" : m.id));

  it("each get a turn of their own, the first with its reasoning", () => {
    const messages = load([
      item("q", "user", "Call me"),
      { type: "reasoning", summary: [{ type: "summary_text", text: "Ask for a number." }] },
      item("a", "assistant", 'root = Text("Leave your number")'),
      item("b", "assistant", 'root = Text("Noted")'),
    ]);
    expect(turns(messages)).toEqual(["q", "a", "|", "b"]);
    expect(messages[1]).toMatchObject({ thought: "Ask for a number." });
    expect(outgoing(messages).map((m) => [m.role, m.content])).toEqual([
      ["user", "Call me"],
      ["assistant", 'root = Text("Leave your number")'],
      ["assistant", 'root = Text("Noted")'],
    ]);
    expect(apart(messages)).toBe(messages); // done once is done
  });

  it("stay one turn when the first goes on with calls", () => {
    expect(turns(load([item("q", "user", "?"), item("a", "assistant", "Let me look"), call, output, item("b", "assistant", "Here")]))).toEqual(["q", "a", "fo", "b"]);
  });

  it("come apart after a turn with calls, and around empty messages", () => {
    const messages: Message[] = [
      { id: "q", role: "user", content: "?" },
      { id: "a", role: "assistant", content: "Here" },
      { id: "e", role: "assistant", content: "" },
      { id: "b", role: "assistant", toolCalls: [{ id: "c", type: "function", function: { name: "find", arguments: "{}" } }] },
      { id: "t", role: "tool", toolCallId: "c", content: "found" },
      { id: "d", role: "assistant", content: "And there" },
    ];
    expect(turns(apart(messages))).toEqual(["q", "a", "e", "|", "b", "t", "d"]);
  });

  it("keep what is on the page when the history is loaded again", () => {
    const first = load([item("q", "user", "Call me"), item("streamed", "assistant", "Leave your number")]);
    const answer = { ...first[1]!, content: ']]>openui:content\nLeave your number\n]]>openui:context\n[{"$sent":true}]' } as Message;
    const again = load([item("q", "user", "Call me"), item("stored", "assistant", "Leave your number"), item("b", "assistant", "Noted")]);
    const merged = mergeHistory([first[0]!, answer], again);
    expect(turns(merged)).toEqual(["q", "streamed", "|", "b"]);
    expect(merged[1]).toBe(answer);
    // The next reload changes nothing.
    expect(mergeHistory(merged, again).every((m, i) => m === merged[i])).toBe(true);
  });
});

describe("a history loaded again", () => {
  const question: Message = { id: "q", role: "user", content: "hi" };
  it("keeps what is on the page, with the user's input, and adds what is new", () => {
    const answer: Message = { id: "a", role: "assistant", content: ']]>openui:content\nt = Text("x")\nroot = Col([t]) // preview\nroot = Col([t, t])\n]]>openui:context\n[{"n":1}]' };
    const reply = toReply({ id: "r", content: "yes", sender: mei });
    const merged = mergeHistory([question, answer], [{ ...question, id: "server-q" }, { id: "server-a", role: "assistant", content: 't = Text("x")\nroot = Col([t, t])' }, reply]);
    expect(merged[0]).toBe(question);
    expect(merged[1]).toBe(answer);
    expect(merged[2]).toBe(reply);
  });

  it("takes the server's answer over one that was cut off, and tells equal messages apart by their calls", () => {
    const call = (id: string): Message => ({ id: `m${id}`, role: "assistant", content: "", toolCalls: [{ id, type: "function", function: { name: "f", arguments: "" } }] });
    const whole: Message = { id: "a", role: "assistant", content: 'root = Text("all of it")' };
    const merged = mergeHistory([question, call("1"), { ...whole, content: 'root = Text("all' }], [question, { ...call("2") }, call("1"), whole]);
    expect(merged.map((m) => m.id)).toEqual(["q", "m2", "m1", "a"]);
    expect(merged[3]).toBe(whole);
  });
});

describe("the stream of replies", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
  const event = (id: string) => ({ id, content: `text ${id}`, sender: { name: "Mei" } });
  const encoder = new TextEncoder();

  /** A server whose nth connection behaves as the nth entry says. */
  function server(...connections: (((write: (text: string | Uint8Array) => void, end: () => void) => void) | number | Error)[]) {
    const requests: Headers[] = [];
    const signals: AbortSignal[] = [];
    const seen: ReplyEvent[] = [];
    const send = (async (_url: string, init: RequestInit) => {
      const next = connections[requests.length] ?? 204;
      requests.push(new Headers(init.headers));
      signals.push(init.signal!);
      if (next instanceof Error) throw next;
      if (typeof next === "number") return new Response(null, { status: next });
      return new Response(new ReadableStream({
        start(controller) {
          init.signal!.addEventListener("abort", () => { try { controller.error(new Error("aborted")); } catch {} });
          next((text) => controller.enqueue(typeof text === "string" ? encoder.encode(text) : text), () => controller.close());
        },
      }));
    }) as typeof fetch;
    const stop = subscribeTo("/events", send, (e) => seen.push(e), { "x-app": "1" });
    return { requests, signals, seen, stop };
  }
  const sse = (id: string) => `id: ${id}\ndata: ${JSON.stringify(event(id))}\n\n`;

  it("reads events however they are cut up", async () => {
    const text = `: hello\r\n\r\nid: 1\r\ndata: ${JSON.stringify(event("1")).replace(",", ",\r\ndata: ")}\r\n\r\nevent: changed\ndata: {}\n\nevent: other\ndata: 1\n\n${sse("é")}`;
    const bytes = encoder.encode(text);
    const { seen, requests } = server((write) => { for (const byte of bytes) write(Uint8Array.of(byte)); });
    await vi.advanceTimersByTimeAsync(10);
    expect(seen).toEqual([event("1"), "changed", event("é")]);
    expect([requests[0]!.get("accept"), requests[0]!.get("x-app"), requests[0]!.get("last-event-id")]).toEqual(["text/event-stream", "1", null]);
  });

  it("skips what is not a message", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { seen } = server((write) => write(`data: nonsense\n\ndata: {"id":"1"}\n\ndata: null\n\n${sse("2")}`));
    await vi.advanceTimersByTimeAsync(10);
    expect(seen).toEqual([event("2")]);
    expect(error).toHaveBeenCalledTimes(3);
  });

  it("reads who has the conversation, and nobody", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const status = (data: string) => `event: status\ndata: ${data}\n\n`;
    const { seen } = server((write) => write(status('{"handledBy":{"name":"Mei"}}') + status("{}") + status('{"handledBy":{}}') + status('{"handledBy":null}')));
    await vi.advanceTimersByTimeAsync(10);
    expect(seen).toEqual([{ handledBy: { name: "Mei" } }, { handledBy: null }]);
    expect(error).toHaveBeenCalledTimes(2);
  });

  it("connects again after an end or a failure, where it left off, and says that something may be missing", async () => {
    const { requests, seen } = server((write, end) => { write(sse("7")); end(); }, 503, new Error("offline"), (write) => write(sse("8")));
    await vi.advanceTimersByTimeAsync(900);
    expect(requests).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(requests.map((h) => h.get("last-event-id"))).toEqual([null, "7", "7", "7"]);
    expect(seen).toEqual([event("7"), "changed", event("8")]);
  });

  it("drops a connection that has gone silent", async () => {
    const { requests, signals } = server(() => {}, () => {});
    await vi.advanceTimersByTimeAsync(62_000);
    expect(signals[0]!.aborted).toBe(true);
    expect(requests).toHaveLength(2);
  });

  it.each([204, 403, 404])("does not ask again after %s", async (status) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { requests } = server(status);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(requests).toHaveLength(1);
  });

  it("stops when told to, also between two attempts", async () => {
    const open = server(() => {});
    const waiting = server(500);
    await vi.advanceTimersByTimeAsync(10);
    open.stop();
    waiting.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(open.signals[0]!.aborted).toBe(true);
    expect([open.requests.length, waiting.requests.length]).toEqual([1, 1]);
  });
});
