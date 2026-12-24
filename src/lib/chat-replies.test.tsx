// @vitest-environment happy-dom
import { EventType, type Message } from "@openuidev/react-ui";
import { library } from "@openuidev/intelligent-ui-library";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatBackend } from "./chat-backend";
import type { ReplyEvent } from "./replies";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mei = { name: "Mei", avatar: "javascript:alert(1)" };
const question: Message = { id: "q", role: "user", content: "Where is my order?" };
const answer: Message = { id: "a", role: "assistant", content: 'root = Text("Let me look")' };

describe("replies in the chat", () => {
  let page: HTMLElement;
  let unmount = () => {};
  let on = (_event: ReplyEvent) => {};
  let history: Message[];
  const getMessages = vi.fn(async () => history);
  const stop = vi.fn();
  const send = vi.fn(async (_: { messages: Message[] }) => new Response("root = Text(\"done\")"));
  const text = () => page.textContent!;
  const until = (what: string) => vi.waitFor(() => act(async () => expect(text()).toContain(what)));

  async function show(address: string) {
    window.history.replaceState(null, "", address);
    vi.resetModules(); // host.ts reads the address once
    const { Chat, defineApp } = await import("./chat-app");
    const thread = { listThreads: async () => ({ threads: [{ id: "t", title: "T", createdAt: "2026-01-01" }] }), getMessages, createThread: vi.fn(), updateThread: vi.fn(), deleteThread: vi.fn() };
    const backend = {
      llm: {
        send,
        streamProtocol: {
          async *parse(response: Response) {
            yield { type: EventType.TEXT_MESSAGE_START, messageId: "m", role: "assistant" };
            yield { type: EventType.TEXT_MESSAGE_CONTENT, messageId: "m", delta: await response.text() };
          },
        },
      },
      storage: { thread },
      subscribe: (_id: string, listen: typeof on) => { on = listen; return stop; },
    } as unknown as ChatBackend;
    const app = defineApp({ id: "test", name: "Test", welcome: "Hi", library, backend, starters: [], texts: { placeholder: "想问什么" } });
    page = document.body.appendChild(document.createElement("div"));
    const root = createRoot(page);
    await act(async () => root.render(<Chat app={app} />));
    unmount = () => act(() => root.unmount());
    await until("Let me look");
  }

  beforeEach(() => {
    history = [question, answer];
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  });
  afterEach(() => { unmount(); vi.clearAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

  it("stand beside the answer before them, once each, and stop with the page", async () => {
    await show("/?thread=t");
    await act(async () => { on({ id: "r1", content: "It is **on its way**", sender: mei }); on({ id: "r1", content: "again", sender: mei }); });
    await until("on its way");
    expect(text()).toContain("Let me look");
    expect(text()).not.toContain("again");
    const reply = page.querySelector(".chat-reply")!;
    expect(reply.querySelector("b")!.textContent).toBe("Mei");
    expect(reply.querySelector("strong")!.textContent).toBe("on its way");
    expect(reply.querySelector("img")).toBeNull(); // not a web address
    await act(async () => on({ id: "r2", content: 'root = Text("a card")', format: "openui", sender: mei }));
    await until("a card");
    expect(text()).not.toContain("root =");
    unmount();
    unmount = () => {};
    expect(stop).toHaveBeenCalled();
  });

  it("load the history again when something may be missing", async () => {
    await show("/?thread=t");
    history = [question, answer, { id: "r9", role: "assistant", content: ']]>openui:content?sender=Mei&format=text\nMissed you' }];
    getMessages.mockClear();
    await act(async () => on("changed"));
    await until("Missed you");
    expect(getMessages).toHaveBeenCalledTimes(1);
    expect(page.querySelectorAll(".chat-reply")).toHaveLength(1);
    await act(async () => on({ id: "r9", content: "Missed you", sender: mei }));
    expect(page.querySelectorAll(".chat-reply")).toHaveLength(1);
  });

  it("say who has taken over, for as long as they have", async () => {
    await show("/?thread=t");
    const status = () => page.querySelector(".chat-handling");
    expect(status()).toBeNull();
    await act(async () => on({ handledBy: { name: "Mei $&", avatar: "https://example.com/mei.png" } }));
    expect(status()!.textContent).toBe("Mei $& has joined");
    expect(status()!.querySelector("img")!.getAttribute("src")).toBe("https://example.com/mei.png");
    await act(async () => on({ handledBy: { name: "Li", avatar: "javascript:alert(1)" } }));
    expect(status()!.textContent).toBe("Li has joined");
    expect(status()!.querySelector("img")).toBeNull();
    await act(async () => on({ handledBy: null }));
    expect(status()).toBeNull();
  });

  it("add no answer, and nothing that waits for one, when a person has the conversation", async () => {
    await show("/?thread=t");
    await act(async () => on({ handledBy: { name: "Mei" } }));
    send.mockResolvedValueOnce(new Response(null, { status: 204 }));
    const input = page.querySelector("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, "Anyone there?");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => page.querySelector<HTMLButtonElement>(".openui-agent-thread-composer__submit-button")!.click());
    await until("Anyone there?");
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(page.querySelectorAll(".openui-shell-thread-message-assistant")).toHaveLength(1);
    expect(page.querySelector(".openui-agent-thread-message-loading")).toBeNull();
    expect(page.querySelector(".chat-trace")).toBeNull();
  });

  it("have the app's words around them, and no way to write when read-only", async () => {
    await show("/?thread=t");
    expect(page.querySelector("textarea")!.placeholder).toBe("想问什么");
    unmount();
    await show("/?thread=t&readonly");
    expect(page.querySelector("textarea")).toBeNull();
    await act(async () => on({ id: "r1", content: "Hello", sender: mei }));
    await until("Hello");
    expect(send).not.toHaveBeenCalled();
  });
});
