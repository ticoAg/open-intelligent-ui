// @vitest-environment happy-dom
import { EventType, type Message } from "@openuidev/react-ui";
import { library as baseLibrary } from "@openuidev/intelligent-ui-library";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatBackend } from "./chat-backend";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const offer = (...questions: string[]) => `root = Col([next])\nnext = FollowUps(${JSON.stringify(questions)})`;
const history: Message[] = [
  { id: "q1", role: "user", content: "first" },
  { id: "a1", role: "assistant", content: offer("Old one?") },
  { id: "q2", role: "user", content: "second" },
  { id: "a2", role: "assistant", content: offer("By train?", "By air?", "By car?", "A fourth?") },
];

describe("follow-up questions", () => {
  let page: HTMLElement;
  let unmount = () => {};
  let finish = () => {};
  const send = vi.fn(async (_: { messages: Message[] }) => new Response(""));
  const button = (label: string) => [...page.querySelectorAll<HTMLButtonElement>(".chat-followups button")].find((b) => b.textContent === label);
  const click = (label: string) => act(async () => button(label)!.click());
  const until = (check: () => void) => vi.waitFor(() => act(async () => check()));

  async function show(address: string) {
    window.history.replaceState(null, "", address);
    vi.resetModules(); // host.ts reads the address once
    const { Chat, defineApp } = await import("./chat-app");
    const { FollowUps } = await import("./follow-ups"); // the one this chat-app shares its context with
    const library = baseLibrary.extend({ components: { add: [FollowUps] } });
    const thread = { listThreads: async () => ({ threads: [{ id: "t", title: "T", createdAt: "2026-01-01" }] }), getMessages: async () => history, createThread: vi.fn(), updateThread: vi.fn(), deleteThread: vi.fn() };
    const backend = {
      llm: {
        send,
        streamProtocol: {
          async *parse() {
            const done = new Promise<void>((resolve) => (finish = resolve));
            yield { type: EventType.TEXT_MESSAGE_START, messageId: "a3", role: "assistant" };
            yield { type: EventType.TEXT_MESSAGE_CONTENT, messageId: "a3", delta: offer("And then?") };
            await done;
          },
        },
      },
      storage: { thread },
    } as unknown as ChatBackend;
    const app = defineApp({ id: "test", name: "Test", welcome: "Hi", library, backend, starters: [] });
    page = document.body.appendChild(document.createElement("div"));
    const root = createRoot(page);
    await act(async () => root.render(<Chat app={app} />));
    unmount = () => act(() => root.unmount());
    await until(() => expect(button("By train?")).toBeDefined());
  }

  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  });
  afterEach(() => { finish(); unmount(); vi.clearAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

  it("are at most three, and only those under the last answer can be asked", async () => {
    await show("/?thread=t");
    expect(button("A fourth?")).toBeUndefined();
    expect(button("Old one?")!.disabled).toBe(true);
    expect(["By train?", "By air?", "By car?"].map((label) => button(label)!.disabled)).toEqual([false, false, false]);
  });

  it("start the next turn with the question that was clicked", async () => {
    await show("/?thread=t");
    await click("By air?");
    await until(() => expect(button("And then?")).toBeDefined());
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].messages.at(-1)).toMatchObject({ role: "user", content: "By air?" });
    // While the answer is on the way, neither it nor an earlier one takes another.
    expect([button("And then?")!.disabled, button("By air?")!.disabled]).toEqual([true, true]);
    await click("By train?");
    expect(send).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    await until(() => expect(button("And then?")!.disabled).toBe(false));
    expect(button("By air?")!.disabled).toBe(true);
  });

  it("cannot be asked when the conversation is read-only", async () => {
    await show("/?thread=t&readonly");
    expect(button("By train?")!.disabled).toBe(true);
  });
});
