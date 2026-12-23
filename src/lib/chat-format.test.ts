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
