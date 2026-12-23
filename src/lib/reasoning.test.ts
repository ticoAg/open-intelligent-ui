import type { ChatCompletionChunk } from "openai/resources/chat/completions";
import { describe, expect, it } from "vitest";
import { runAgent } from "./agent/run";
import { withReasoningSummary } from "./chat-handler";
import { observeReasoning, reasoningDelta, reasoningText } from "./reasoning";

describe("streamed reasoning", () => {
  it("selects one plaintext representation and skips opaque or malformed fields", () => {
    expect(reasoningText({ reasoning_content: "one", reasoning: "one" })).toBe("one");
    expect(reasoningText({ reasoning: "two" })).toBe("two");
    expect(reasoningText({ reasoning_details: [
      null, { type: "reasoning.encrypted", data: "secret" },
      { type: "reasoning.text", text: "A", signature: "secret" },
      { type: "reasoning.summary", summary: "B" },
    ] })).toBe("AB");
    expect(reasoningText({ reasoning_content: {}, reasoning_details: "invalid" })).toBe("");
    expect(reasoningText(undefined)).toBe("");
  });

  it("keeps reasoning out of the answer even when the same chunk carries both", async () => {
    async function* chunks() {
      for (const delta of [{ reasoning_content: "a" }, { reasoning: "b", content: "answer" }, { content: "!" }]) {
        yield { choices: [{ delta }] } as ChatCompletionChunk;
      }
    }
    const events = [];
    for await (const event of runAgent(chunks())) events.push(event);
    expect(events.map((e) => e.type)).toEqual([
      "response.output_item.added", reasoningDelta, reasoningDelta, "response.output_text.delta",
      "response.output_text.delta", "response.output_text.done", "response.completed",
    ]);
    expect(events.at(-2)).toMatchObject({ text: "answer!" });
  });

  it("observes split UTF-8 and batched SSE events without changing the adapter input", async () => {
    const source = [
      'data: {"type":"response.reasoning_text.delta","delta":"路线"}\r\n\r\n',
      'data: {"type":"response.output_text.delta","delta":"answer"}\n\n',
      'data: {"type":"response.reasoning_text.delta","delta":42}\n\n',
      'data: {"type":"response.output_item.added","item":{"type":"message","id":"m"}}\n\n',
      'data: {"type":"response.output_item.added","item":{"type":"function_call","id":"i","call_id":"c"}}\n\n',
      'data: {"type":"response.output_item.added","item":{"type":"function_call_output","call_id":"c"}}\n\n',
      'data: response.reasoning.invalid\n\n',
      'data: {"type":"response.reasoning_summary_text.delta","delta":"摘要"}',
    ].join("");
    const bytes = new TextEncoder().encode(source);
    const seen: string[] = [];
    const stream = new ReadableStream({
      start(controller) {
        const split = bytes.findIndex((b) => b > 127) + 1;
        controller.enqueue(bytes.slice(0, split));
        controller.enqueue(bytes.slice(split));
        controller.close();
      },
    }).pipeThrough(observeReasoning((text) => seen.push(text), (id) => seen.push(`call ${id}`)));
    expect(await new Response(stream).text()).toBe(source);
    expect(seen).toEqual(["路线", "call c", "摘要"]);
  });

  it("asks again without a summary only when the summary is what was refused", async () => {
    type Events = { type: string; message?: string }[];
    async function run(withSummary: Events | { status: number; message: string }) {
      const asked: boolean[] = [];
      const seen: string[] = [];
      const events = await withReasoningSummary(async (summary) => {
        asked.push(summary);
        if (summary && !Array.isArray(withSummary)) throw withSummary;
        return (async function* () {
          yield* summary ? (withSummary as Events) : [{ type: "plain" }];
        })();
      });
      for await (const event of events) seen.push(event.type);
      return { asked, seen };
    }
    const refused = { type: "error", message: "Unsupported parameter: 'reasoning.summary'" };
    expect(await run([{ type: "response.created" }, { type: "text" }])).toEqual({ asked: [true], seen: ["response.created", "text"] });
    expect(await run({ status: 400, message: refused.message })).toEqual({ asked: [true, false], seen: ["plain"] });
    expect(await run([{ type: "response.created" }, refused])).toEqual({ asked: [true, false], seen: ["response.created", "plain"] });
    expect(await run([{ type: "text" }, refused])).toEqual({ asked: [true], seen: ["text", "error"] });
    expect(await run([{ type: "error", message: "No credits" }])).toEqual({ asked: [true], seen: ["error"] });
    await expect(run({ status: 401, message: "bad key" })).rejects.toMatchObject({ status: 401 });
  });
});
