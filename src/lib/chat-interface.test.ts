import { EventType, processStreamedMessage, type Message } from "@openuidev/react-ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { httpBackend } from "./chat-backend";
import { openAIResponses, type ChatFormat } from "./chat-format";
import { chatInterface } from "./chat-interface";
import { sentInHost } from "./host";
import { toReply } from "./replies";

vi.mock("./host", async (original) => ({ ...(await original<object>()), sentInHost: vi.fn() }));

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => setTimeout(run));
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
});
afterEach(() => vi.unstubAllGlobals());

const answer = 'title = Text("Hi")\nroot = Col([title])';

// A protocol that is nothing like Responses: plain JSON messages, one event per line.
const lines: ChatFormat = {
  messages: { toApi: (messages) => messages.map((m) => [m.role, m.content]), fromApi: () => [] },
  stream: {
    async *parse(response) {
      for (const line of (await response.text()).split("\n")) {
        const [kind, value] = JSON.parse(line);
        if (kind === "think") yield { type: EventType.REASONING_MESSAGE_CONTENT, messageId: "r", delta: value };
        else if (kind === "call") yield { type: EventType.TOOL_CALL_START, toolCallId: value, toolCallName: "search" };
        else if (kind === "start") yield { type: EventType.TEXT_MESSAGE_START, messageId: "m", role: "assistant" };
        else yield { type: EventType.TEXT_MESSAGE_CONTENT, messageId: "m", delta: value };
      }
    },
  },
};

const backends = {
  "OpenAI Responses": {
    format: openAIResponses,
    body: [
      { type: "response.reasoning_text.delta", delta: "why" },
      { type: "response.output_item.added", item: { type: "function_call", id: "i", call_id: "a", name: "search" } },
      ...answer.split(/(?<=\n)/).map((delta) => ({ type: "response.output_text.delta", item_id: "m", delta })),
    ].map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""),
  },
  "another format": {
    format: lines,
    body: [["think", "why"], ["call", "a"], ["start"], ...answer.split(/(?<=\n)/).map((text) => ["text", text])].map((line) => JSON.stringify(line)).join("\n"),
  },
};

describe.each(Object.entries(backends))("chat over %s", (name, { format, body }) => {
  it("shows the same answer and sends the conversation in that format", async () => {
    const fetch = vi.fn(async (..._: [string, RequestInit]) => new Response(body));
    vi.stubGlobal("fetch", fetch);
    const { llm } = chatInterface(httpBackend({ url: "/chat", format, headers: { "x-app": "1" } }).llm, { components: { Text: {}, Col: {} } });
    const preview = "root = Col([old]) // preview\n";
    const messages: Message[] = [
      { id: "1", role: "user", content: "first" },
      { id: "2", role: "assistant", content: `old = Text("x")\n${preview}root = Col([old])` },
      { id: "3", role: "user", content: "second" },
    ];
    const response = await llm.send({ threadId: "t", messages, signal: new AbortController().signal });

    const [url, init] = fetch.mock.calls[0];
    expect([url, new Headers(init.headers).get("x-app")]).toEqual(["/chat", "1"]);
    const sent = JSON.parse(String(init.body));
    expect(sent.threadId).toBe("t");
    const cleaned = messages.map((m) => (m.id === "2" ? { ...m, content: 'old = Text("x")\nroot = Col([old])' } : m)) as Message[];
    expect(sent.messages).toEqual(JSON.parse(JSON.stringify(format.messages.toApi(cleaned))));

    const shown = new Map<string, Message>();
    const show = (message: Message) => { shown.set(message.id, message); };
    await processStreamedMessage({ response, adapter: llm.streamProtocol, createMessage: show, updateMessage: show });
    const [asked, answered] = [...shown.values()];
    expect(asked).toMatchObject({ toolCalls: [{ id: "a", function: { name: "search" } }] });
    expect(answered.content).toBe('title = Text("Hi")\nroot = Col([title]) // preview\nroot = Col([title])');
  });
});

describe("what the host page hears of a question", () => {
  beforeEach(() => vi.mocked(sentInHost).mockClear());

  it("is the thread and whether it starts it, not the words, once the backend has taken it", async () => {
    const answers = [500, 204, 200];
    const send = async () => new Response(null, { status: answers.shift() });
    const { llm } = chatInterface({ send, streamProtocol: { async *parse() {} } }, { components: {} });
    const question = (id: string): Message => ({ id, role: "user", content: "secret" });
    const ask = (messages: Message[]) => llm.send({ threadId: "t", messages, signal: new AbortController().signal });
    const reply = toReply({ id: "r", content: "Hello", sender: { name: "Mei" } });
    const refused = question("1");
    await ask([reply, refused]);
    expect(sentInHost).not.toHaveBeenCalled();
    const taken = question("2");
    await ask([reply, refused, taken]);
    await ask([reply, refused, taken, { id: "a", role: "assistant", content: "x" }, question("3")]);
    expect(vi.mocked(sentInHost).mock.calls).toEqual([[{ threadId: "t", first: true }], [{ threadId: "t", first: false }]]);
  });
});
