import { EventType, openAIResponsesAdapter } from "@openuidev/react-ui";
import { describe, expect, it } from "vitest";
import { openAIResponses } from "./chat-format";

const encoder = new TextEncoder();
const sse = (...events: object[]) => events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");
const thought = (delta: unknown) => ({ type: "response.reasoning_text.delta", delta });
const call = (id: string) => ({ type: "response.output_item.added", item: { type: "function_call", id: `i-${id}`, call_id: id, name: "search" } });
const text = (delta: string) => ({ type: "response.output_text.delta", item_id: "m", delta });

function inPieces(source: string, size: number) {
  const bytes = encoder.encode(source);
  return new Response(new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size));
      controller.close();
    },
  }));
}

async function eventsOf(response: Response, stream = openAIResponses.stream) {
  const events = [];
  for await (const event of stream.parse(response)) events.push(event);
  return events;
}

const show = (events: Awaited<ReturnType<typeof eventsOf>>) => events.flatMap((event) => {
  if (event.type === EventType.REASONING_MESSAGE_CONTENT) return `(${event.delta})`;
  if (event.type === EventType.TOOL_CALL_START) return `[${event.toolCallId}]`;
  return event.type === EventType.TEXT_MESSAGE_CONTENT ? event.delta : [];
});

describe("OpenAI Responses format", () => {
  // One byte at a time, cut inside characters, and all at once.
  it.each([1, 7, 1e6])("keeps reasoning, calls and text in order, %i bytes at a time", async (size) => {
    const source = sse(thought("路线"), thought("？"), call("a"), thought(42), thought("then"), call("b"), text("答案"), text("!"))
      + "data: response.reasoning_ invalid\n\ndata: [DONE]\n\n"
      + 'data: {"type":"response.reasoning_summary_text.delta","delta":"摘要"}'; // no line end
    const shown = show(await eventsOf(inPieces(source, size))).join("").replaceAll(")(", "");
    expect(shown).toBe("(路线？)[a](then)[b]答案!(摘要)");
  });

  it("reads a history that a server stored the way it was sent", () => {
    const sent = openAIResponses.messages.toApi([{ id: "q", role: "user", content: "Hello" }, { id: "a", role: "assistant", content: "Hi" }]) as object[];
    const stored = sent.map((item, i) => ({ ...item, id: `m${i}` }));
    expect(openAIResponses.messages.fromApi(stored)).toMatchObject([{ id: "m0", role: "user", content: "Hello" }, { id: "m1", role: "assistant", content: "Hi" }]);
  });

  it("keeps a history's reasoning, and what it says about each call", () => {
    const history = openAIResponses.messages.fromApi([
      { id: "q", type: "message", role: "user", content: "Where is my order?" },
      { id: "r1", type: "reasoning", summary: [{ type: "summary_text", text: "Look it up." }] },
      { id: "c", type: "function_call", call_id: "a", name: "find_order", arguments: "{}", title: "Looking up your order" },
      { id: "o", type: "function_call_output", call_id: "a", output: "{}", title: "Found your order", summary: "Arrives tomorrow" },
      { id: "c2", type: "function_call", call_id: "b", name: "find_parcel", arguments: "{}" },
      { id: "o2", type: "function_call_output", call_id: "b", status: "failed" },
      { id: "r2", type: "reasoning", content: [{ type: "reasoning_text", text: "Say when." }] },
      { type: "message", role: "assistant", content: "Tomorrow." },
    ]) as unknown as Record<string, unknown>[];
    expect(history).toMatchObject([
      { role: "user" },
      { role: "assistant", toolCalls: [{ id: "a", title: "Found your order", summary: "Arrives tomorrow", thought: "Look it up." }, { id: "b" }] },
      { role: "tool", toolCallId: "a" },
      { role: "tool", toolCallId: "b", error: "failed" },
      { role: "assistant", content: "Tomorrow.", thought: "Say when." },
    ]);
    // None of it goes back to the backend.
    expect(JSON.stringify(openAIResponses.messages.toApi(history as never))).not.toMatch(/title|thought|Look it up/);
  });

  it("gives a call's events its title, summary and failure", async () => {
    const source = sse(
      { type: "response.output_item.added", item: { type: "function_call", id: "i", call_id: "a", name: "find_order", title: "Looking" } },
      { type: "response.output_item.added", item: { type: "function_call_output", id: "o", call_id: "a", output: "", status: "failed", summary: "No such order" } },
    );
    const events = await eventsOf(inPieces(source, 9));
    expect(events).toMatchObject([
      { type: EventType.TOOL_CALL_START, toolCallId: "a", title: "Looking" },
      { type: EventType.TOOL_CALL_RESULT, toolCallId: "a", title: "Looking", summary: "No such order", isError: true, error: "failed" },
    ]);
  });

  it("passes everything else on as OpenUI's adapter reads it", async () => {
    const source = sse(call("a"), { type: "response.function_call_arguments.delta", item_id: "i-a", delta: "{}" },
      { type: "response.function_call_arguments.done", item_id: "i-a" }, thought("why"), text("x"), { type: "response.output_text.done", item_id: "m" }).replaceAll("\n", "\r\n");
    const events = await eventsOf(inPieces(source, 5));
    expect(events.filter((event) => event.type !== EventType.REASONING_MESSAGE_CONTENT))
      .toEqual(await eventsOf(inPieces(source, 5), openAIResponsesAdapter()));
  });

  it("gives out reasoning before anything else has arrived", async () => {
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
    const writer = writable.getWriter();
    const events = openAIResponses.stream.parse(new Response(readable))[Symbol.asyncIterator]();
    for (const delta of ["one", "two"]) {
      void writer.write(encoder.encode(sse(thought(delta))));
      expect((await events.next()).value).toMatchObject({ type: EventType.REASONING_MESSAGE_CONTENT, delta });
    }
    void writer.close();
    expect((await events.next()).done).toBe(true);
  });

  it("fails when the connection does, after what already came", async () => {
    const response = new Response(new ReadableStream({
      start: (controller) => controller.enqueue(encoder.encode(sse(thought("why")))),
      pull: (controller) => controller.error(new Error("lost")),
    }));
    const events = openAIResponses.stream.parse(response)[Symbol.asyncIterator]();
    expect((await events.next()).value).toMatchObject({ delta: "why" });
    await expect(events.next()).rejects.toThrow("lost");
  });
});

describe("a history whose calls have no arguments", () => {
  it.each(["function_call", "mcp_call"])("still shows: %s", (type) => {
    const messages = openAIResponses.messages.fromApi([
      { id: "q", type: "message", role: "user", content: "Where is my order?" },
      { id: "c", type, call_id: "c", name: "find_order" },
      ...(type === "function_call" ? [{ id: "o", type: "function_call_output", call_id: "c" }] : []),
    ] as never);
    const calls = messages.flatMap((m) => (m.role === "assistant" ? (m.toolCalls ?? []) : []));
    expect(calls.map((c) => c.function.arguments)).toEqual([""]);
  });
});
