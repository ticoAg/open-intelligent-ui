import type { ChatCompletionChunk, ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runAgent, type AgentTool } from "./run";
import { createWebTools, pageText } from "./web-tools";

type Delta = Record<string, unknown>;
async function* reply(...deltas: Delta[]) {
  for (const delta of deltas) yield { choices: [{ delta }] } as unknown as ChatCompletionChunk;
}
const call = (index: number, name: string, args: string) => ({ tool_calls: [{ index, id: "same", function: { name, arguments: args } }] });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function run(replies: Delta[][], tools: AgentTool[], signal = new AbortController().signal) {
  const asked: { messages: ChatCompletionMessageParam[]; mayUseTools: boolean }[] = [];
  const events: { type: string; delta?: string; item?: Record<string, unknown> }[] = [];
  const rest = replies.slice(1);
  const ask = async (messages: ChatCompletionMessageParam[], mayUseTools: boolean) => {
    asked.push({ messages: [...messages], mayUseTools });
    return reply(...(rest.shift() ?? replies.at(-1)!));
  };
  for await (const event of runAgent(reply(...replies[0]!), { messages: [{ role: "user", content: "q" }], tools, signal, ask })) events.push(event as (typeof events)[number]);
  return { asked, events };
}

describe("agent", () => {
  const echo: AgentTool = { name: "echo", description: "", parameters: {}, run: async ({ text }) => ({ content: `long ${text}`, display: String(text) }) };

  it("runs the calls of a reply, shows the short result and answers from the full one", async () => {
    const { asked, events } = await run(
      [
        [{ reasoning_content: "why" }, call(0, "echo", '{"te'), call(0, "", 'xt":"a"}'), call(1, "echo", '{"text":"b"}')],
        [{ reasoning_content: "ok" }, { content: 'root = Text("done")' }],
      ],
      [echo],
    );
    expect(asked).toHaveLength(1);
    const [, assistant, ...results] = asked[0]!.messages as unknown as Record<string, any>[];
    expect(assistant).toMatchObject({ role: "assistant", content: null, reasoning_content: "why" });
    expect(assistant.tool_calls.map((c: any) => c.function.arguments)).toEqual(['{"text":"a"}', '{"text":"b"}']);
    expect(results.map((r) => r.content)).toEqual(["long a", "long b"]);
    expect(results.map((r) => r.tool_call_id)).toEqual(assistant.tool_calls.map((c: any) => c.id));
    expect(new Set(results.map((r) => r.tool_call_id)).size).toBe(2);
    expect(events.filter((e) => e.item?.type === "function_call_output").map((e) => e.item!.output)).toEqual(["a", "b"]);
    expect(events.filter((e) => e.type === "response.output_text.delta").map((e) => e.delta)).toEqual(['root = Text("done")']);
    expect(events.at(-1)!.type).toBe("response.completed");
  });

  it("gives the model failures, unknown tools and bad arguments as results", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const broken: AgentTool = { ...echo, name: "broken", run: async () => { throw new Error("no quota"); } };
    const { asked, events } = await run([[call(0, "broken", "{}"), call(1, "nope", "{}"), call(2, "echo", "{oops")], [{ content: "x" }]], [echo, broken]);
    const results = asked[0]!.messages.slice(2).map((m) => m.content as string);
    expect(results[0]).toBe("Error: no quota");
    expect(results[1]).toMatch(/no tool named nope/);
    expect(results[2]).toMatch(/^Error: /);
    expect(events.filter((e) => e.item?.error)).toHaveLength(3);
  });

  const loop = [call(0, "echo", '{"text":"a"}')];

  it("tells the model to answer after three rounds", async () => {
    const { asked } = await run([loop, loop, loop, [{ content: "x" }]], [echo]);
    expect(asked.map((a) => a.mayUseTools)).toEqual([true, true, false]);
    expect(asked.map((a) => a.messages.at(-1)!.role)).toEqual(["tool", "tool", "user"]);
  });

  it("asks once more when the reply is empty, then reports it", async () => {
    const { asked, events } = await run([loop, [{ reasoning_content: "I should search" }], [{ content: "x" }]], [echo]);
    expect(asked.map((a) => a.mayUseTools)).toEqual([true, false]);
    expect(events.at(-1)!.type).toBe("response.completed");
    await expect(run([loop, [{ content: " " }]], [echo])).rejects.toThrow(/empty answer/);
    await expect(run([loop], [echo])).rejects.toThrow(/empty answer/); // calls although it may not
  });

  it("says when the output limit cut the answer off", async () => {
    async function* cut() {
      yield { choices: [{ delta: { content: "root = Te" }, finish_reason: "length" }] } as unknown as ChatCompletionChunk;
    }
    const events: { type: string }[] = [];
    for await (const event of runAgent(cut())) events.push(event as { type: string });
    expect(events.at(-1)!.type).toBe("response.incomplete");
  });

  it("stops when the user stops the answer", async () => {
    const stop = new AbortController();
    const slow: AgentTool = { ...echo, run: async () => { stop.abort(); throw new Error("aborted"); } };
    await expect(run([[call(0, "echo", "{}")]], [slow], stop.signal)).rejects.toThrow();
  });
});

describe("web tools", () => {
  const signal = new AbortController().signal;
  function serve(data: unknown, status = 200, message = "success") {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ message, data }, { status }));
    vi.stubGlobal("fetch", fetch);
    return fetch;
  }

  it("writes results the chat can show as links, and drops other addresses", async () => {
    serve({ results: [
      { title: "A\n page", url: "https://a.example/x", snippet: "short", content: "longer\n text", published_at: "2026-12-01" },
      { title: "Bad", url: "javascript:alert(1)" },
    ] });
    const [search] = createWebTools("");
    expect(await search!.run({ query: " q " }, signal)).toEqual({
      content: "[1] A page\nURL: https://a.example/x\nPublished: 2026-12-01\nlonger text",
      display: "[1] A page\nURL: https://a.example/x",
    });
    await expect(search!.run({ query: "" }, signal)).rejects.toThrow(/query/);
  });

  it("reads only pages it found or the user named", async () => {
    const fetch = serve({ results: [{ title: "A", url: "https://a.example/x" }], title: "A", content: "[Menu](https://a.example/menu) hello" });
    const [search, read] = createWebTools("see https://user.example/doc please");
    await expect(read!.run({ url: "https://a.example/x" }, signal)).rejects.toThrow(/only pages/);
    await search!.run({ query: "q" }, signal);
    expect(await read!.run({ url: "https://a.example/x" }, signal)).toEqual({ content: "A\nURL: https://a.example/x\n\nMenu hello", display: "A\nhttps://a.example/x" });
    await read!.run({ url: "https://user.example/doc" }, signal);
    await expect(read!.run({ url: "https://evil.example/?q=secret" }, signal)).rejects.toThrow(/only pages/);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("reports the service's error", async () => {
    serve(undefined, 402, "Daily free quota exhausted.");
    await expect(createWebTools("")[0]!.run({ query: "q" }, signal)).rejects.toThrow("AnySearch 402: Daily free quota exhausted.");
  });

  it("cuts long pages and says so", () => {
    expect(pageText("x".repeat(20_000))).toMatch(/^x{12000}\n\[The page goes on/);
  });
});
