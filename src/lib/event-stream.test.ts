import { afterEach, expect, it, vi } from "vitest";
import { eventStream } from "./event-stream";

afterEach(() => vi.useRealTimers());

const textOf = (stream: ReadableStream<Uint8Array>) => new Response(stream).text();

it("relays events without the prompt, and says when the answer was cut off", async () => {
  async function* events() {
    yield { type: "response.created", response: { id: "r", instructions: "long", safety_identifier: "s" } };
    yield { type: "response.incomplete" };
  }
  const lines = (await textOf(eventStream(events()))).trim().split("\n\n").map((line) => JSON.parse(line.slice(6)));
  expect(lines).toEqual([{ type: "response.created", response: { id: "r" } }, { type: "response.incomplete" }, { type: "error", message: expect.stringContaining("cut off") }]);
});

it("reports a failure as the last event", async () => {
  async function* events() {
    yield { type: "a" };
    throw new Error("gone");
  }
  expect(await textOf(eventStream(events()))).toBe('data: {"type":"a"}\n\ndata: {"type":"error","message":"gone"}\n\n');
});

it("keeps a silent connection open until the answer ends or the reader leaves", async () => {
  vi.useFakeTimers();
  async function* events() {
    await new Promise((resolve) => setTimeout(resolve, 40_000));
    yield { type: "a" };
  }
  const text = textOf(eventStream(events()));
  await vi.advanceTimersByTimeAsync(40_000);
  expect(await text).toBe(':\n\n:\n\ndata: {"type":"a"}\n\n');
  expect(vi.getTimerCount()).toBe(0);

  const left = eventStream((async function* () { await new Promise(() => {}); })());
  expect(vi.getTimerCount()).toBe(1);
  await left.cancel();
  expect(vi.getTimerCount()).toBe(0);
});
