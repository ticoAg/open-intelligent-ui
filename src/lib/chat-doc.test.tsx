// @vitest-environment happy-dom
import { AgentInterface, EventType, type AGUIEvent, type AssistantMessage, type ChatLLM, type Message, useThread, useThreadList } from "@openuidev/react-ui";
import { library as baseLibrary } from "@openuidev/intelligent-ui-library";
import { buildMessage, parseMessage } from "@openuidev/react-lang";
import { act, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod/v4";
import { actionMessage, answerMessage } from "./chat-answer";
import type { BackendLLM } from "./chat-backend";
import { DocPane, docSessions, withDocument } from "./chat-doc";
import type { DocStore, SharedDoc } from "./shared-doc";
import { documentFunctions } from "./shared-doc-functions";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const library = baseLibrary.extend({ functions: { add: documentFunctions } });
const content = { schema: z.object({ n: z.number(), name: z.string() }), initial: { n: 0, name: "new" } };
const memory = (doc: SharedDoc | null = null): DocStore => ({
  load: async () => doc,
  save: async (_id, data, baseRev) => (doc = { rev: baseRev + 1, data }),
  keep: (_id, next) => { doc = next; },
});

describe("$doc in an answer", () => {
  const program = `root = Col([Text("n is " + $doc.n), Text("name " + $doc.name), Button("Add", @Set($doc, @With($doc, {n: $doc.n + 1}))), Button("Break", @Set($doc, {n: "x"})), Text("mine " + $mine), Button("Mine", @Set($mine, $mine + 1)), Input("note")])
$mine = 1`;
  const answer: AssistantMessage = { id: "a", role: "assistant", content: program };
  let page: HTMLElement;
  let messages: Message[]; // as they are now
  let unmount = () => {};
  const text = () => page.textContent!;
  const click = (label: string) => act(async () => [...page.querySelectorAll("button")].find((b) => b.textContent === label)!.click());

  async function show(store: DocStore, saved: Message[]) {
    messages = saved;
    const sessions = docSessions(content, store);
    const document = { ...content, name: "Counter", icon: null, view: ({ data }: { data: { n: number } }) => <output>{data.n}</output> } as never;
    const AssistantMessage = answerMessage({ sessions, library });
    const llm: ChatLLM = { send: vi.fn(), streamProtocol: { async *parse() {} } };
    const threads = [{ id: "t", title: "T", createdAt: "2026-01-01" }];
    const thread = {
      listThreads: async () => ({ threads }), getMessages: async () => messages,
      createThread: vi.fn(), updateThread: vi.fn(), deleteThread: vi.fn(),
    };
    page = window.document.body.appendChild(window.document.createElement("div"));
    const root = createRoot(page);
    await act(async () => {
      root.render(
        <AgentInterface llm={llm} storage={{ thread } as never} components={{ AssistantMessage }} disableThemeProvider>
          <Select />
          <Watch onChange={(next) => { messages = next; }} />
          <DocPane document={document} sessions={sessions} />
        </AgentInterface>,
      );
    });
    unmount = () => act(() => root.unmount());
    await vi.waitFor(() => act(async () => expect(text()).toContain("n is ")));
    return sessions("t");
  }

  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  });
  afterEach(() => { unmount(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.document.body.replaceChildren(); });

  // OpenUI does not promise that initialState still counts after the first render. This is the test that says whether it does.
  it("follows the document after the answer is on the page", async () => {
    const session = await show(memory({ rev: 1, data: { n: 5, name: "five" } }), [answer]);
    expect(text()).toContain("n is 5");
    await act(async () => void session.change({ n: 6, name: "six" }));
    expect(text()).toContain("n is 6");
    expect(text()).toContain("name six");
    await act(async () => session.undo());
    expect(text()).toContain("n is 5");
  });

  it("changes the document from a button, and all else stays in the message", async () => {
    const session = await show(memory({ rev: 1, data: { n: 5, name: "five" } }), [answer]);
    await click("Add");
    expect(session.read()).toMatchObject({ data: { n: 6, name: "five" }, canUndo: true });
    expect(page.querySelector("output")!.textContent).toBe("6");
    await click("Mine");
    expect(text()).toContain("mine 2");
    await click("Add");
    await act(async () => session.undo());
    expect(text()).toContain("n is 6");
    expect(text()).toContain("mine 2");
    expect(session.read().canUndo).toBe(true);
  });

  // The document changes elsewhere in the same moment as something in the answer: what the renderer reports then still holds the old one.
  it("does not take the document an answer held a moment ago for an edit", async () => {
    const note = { ...answer, content: buildMessage({ content: program, context: [{ note: { value: "hi", componentType: "Input" } }] }) };
    const session = await show(memory({ rev: 1, data: { n: 5, name: "five" } }), [note]);
    const mine = [...page.querySelectorAll("button")].find((b) => b.textContent === "Mine")!;
    await act(async () => { mine.click(); session.change({ n: 6, name: "six" }); });
    expect(session.read().data).toEqual({ n: 6, name: "six" });
    await act(async () => { session.change({ n: 7, name: "seven" }); mine.click(); });
    expect(session.read().data).toEqual({ n: 7, name: "seven" });
    expect(text()).toContain("n is 7");
    expect(text()).toContain("mine 3");
  });

  it("keeps the document out of the saved message", async () => {
    await show(memory({ rev: 1, data: { n: 5, name: "five" } }), [answer]);
    await click("Add");
    await click("Mine");
    expect(parseMessage(messages[0]!.content as string).context).toEqual([{ $mine: 2 }]);
  });

  it("puts the document back after a button wrote something invalid", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const session = await show(memory({ rev: 1, data: { n: 5, name: "five" } }), [answer]);
    await click("Break");
    expect(session.read().data).toEqual({ n: 5, name: "five" });
    expect(text()).toContain("n is 5");
    expect(text()).toContain("name five");
  });

  it("ignores a document an old answer declares", async () => {
    const session = await show(memory({ rev: 3, data: { n: 5, name: "five" } }), [{ ...answer, content: `${program}\n$doc = {n: 1, name: "old"}` }]);
    expect(text()).toContain("n is 5");
    expect(session.read()).toMatchObject({ rev: 3, canUndo: false });
  });
});

/** Opens the one saved thread, as a click in the sidebar does. */
function Select() {
  const select = useThreadList((s) => s.selectThread);
  useEffect(() => select("t"), [select]);
  return null;
}

function Watch({ onChange }: { onChange: (messages: Message[]) => void }) {
  const messages = useThread((s) => s.messages);
  useEffect(() => { if (messages.length) onChange(messages); }, [messages, onChange]);
  return null;
}

describe("the document in a conversation", () => {
  const events = [
    { type: EventType.TOOL_CALL_START, toolCallId: "1", toolCallName: "save_doc" },
    { type: EventType.TOOL_CALL_START, toolCallId: "2", toolCallName: "other" },
    { type: EventType.TOOL_CALL_RESULT, toolCallId: "2", messageId: "2", content: '{"rev":9,"data":{"n":9,"name":"no"}}' },
    { type: EventType.TOOL_CALL_RESULT, toolCallId: "1", messageId: "1", content: '{"rev":1,"data":{"n":7,"name":"yes"}}' },
  ];

  it("goes out with each question and comes back from save_doc, into its own thread", async () => {
    const send = vi.fn<BackendLLM["send"]>(async () => new Response());
    const sessions = docSessions(content, memory());
    const llm = withDocument({ send, streamProtocol: { async *parse() { yield* events as unknown as AGUIEvent[]; } } }, sessions);
    const response = await llm.send({ threadId: "t", messages: [], signal: new AbortController().signal } as never);
    expect(send.mock.lastCall![0].doc).toEqual({ rev: 0, data: content.initial });
    const seen = [];
    for await (const event of llm.streamProtocol.parse(response)) seen.push(event);
    expect(seen).toHaveLength(events.length);
    expect(sessions("t").read()).toMatchObject({ rev: 1, data: { n: 7, name: "yes" } });
    expect(sessions("other").read().rev).toBe(0);
  });

  it("is saved before the model is asked about it", async () => {
    const order: string[] = [];
    const store = memory();
    const save = store.save;
    store.save = async (...args) => { await new Promise((r) => setTimeout(r, 5)); order.push("saved"); return save(...args); };
    const sessions = docSessions(content, store);
    const llm = withDocument({ send: async ({ doc }) => { order.push(`asked about rev ${doc!.rev}`); return new Response(); }, streamProtocol: { async *parse() {} } }, sessions);
    await sessions("t").open();
    sessions("t").change({ n: 1, name: "edit" });
    await llm.send({ threadId: "t", messages: [] } as never);
    expect(order).toEqual(["saved", "asked about rev 1"]);
  });

  it("stays out of what a click sends", () => {
    const event = { type: "continue_conversation", humanFriendlyMessage: "Go on", params: {}, formState: { $doc: { value: { n: 1 } } } };
    expect(actionMessage(event as never)).not.toContain("$doc");
    expect(actionMessage({ ...event, formState: { ...event.formState, size: "L" } } as never)).toContain('{"size":"L"}');
  });
});
