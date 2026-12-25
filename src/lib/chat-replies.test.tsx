// @vitest-environment happy-dom
import { EventType, type Message } from "@openuidev/react-ui";
import { library } from "@openuidev/intelligent-ui-library";
import { defineComponent } from "@openuidev/react-lang";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod/v4";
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
  const resizes = new Set<() => void>();
  const getMessages = vi.fn(async () => history);
  const stop = vi.fn();
  const send = vi.fn(async (_: { messages: Message[] }) => new Response("root = Text(\"done\")"));
  const text = () => page.textContent!;
  const until = (what: string) => vi.waitFor(() => act(async () => expect(text()).toContain(what)));

  async function show(address: string, first = "Let me look") {
    window.history.replaceState(null, "", address);
    vi.resetModules(); // host.ts reads the address once
    const { Chat, defineApp } = await import("./chat-app");
    const { FollowUps } = await import("./follow-ups");
    const Tick = defineComponent({
      name: "Tick",
      props: z.object({}),
      description: "Keeps what the user did to itself.",
      component: function Component() {
        const [done, setDone] = useState(false);
        return <button onClick={() => setDone(true)}>{done ? "Saved" : "Save"}</button>;
      },
    });
    const thread = { listThreads: async () => ({ threads: [{ id: "t", title: "T", createdAt: "2026-01-01" }] }), getMessages, createThread: vi.fn(), updateThread: vi.fn(), deleteThread: vi.fn() };
    const backend = {
      llm: {
        send,
        streamProtocol: {
          async *parse(response: Response) {
            // Each part between "|" is a message of its own.
            for (const [i, delta] of (await response.text()).split("|").entries()) {
              yield { type: EventType.TEXT_MESSAGE_START, messageId: `m${i}`, role: "assistant" };
              yield { type: EventType.TEXT_MESSAGE_CONTENT, messageId: `m${i}`, delta };
            }
          },
        },
      },
      storage: { thread },
      subscribe: (_id: string, listen: typeof on) => { on = listen; return stop; },
    } as unknown as ChatBackend;
    const app = defineApp({ id: "test", name: "Test", welcome: "Hi", library: library.extend({ components: { add: [FollowUps, Tick] } }), backend, starters: [], texts: { placeholder: "想问什么" } });
    page = document.body.appendChild(document.createElement("div"));
    const root = createRoot(page);
    await act(async () => root.render(<Chat app={app} />));
    unmount = () => act(() => root.unmount());
    await until(first);
  }

  const button = (name: string) => [...page.querySelectorAll("button")].find((b) => b.textContent === name)!;
  const card = 'root = Col([Text("Leave your number"), Tick(), FollowUps(["Which number?"])])';
  const noted: Message = { id: "b", role: "assistant", content: 'root = Col([Text("We have it"), FollowUps(["What next?"])])' };

  beforeEach(() => {
    history = [question, answer];
    vi.stubGlobal("ResizeObserver", class {
      constructor(private run: () => void) {}
      observe(el: Element) { if (el.matches(".openui-agent-thread-scroll-area")) resizes.add(this.run); }
      unobserve() {}
      disconnect() { resizes.delete(this.run); }
    });
    resizes.clear();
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

  it("come into view at once, one after the other and in a tab in the background", async () => {
    await show("/?thread=t");
    vi.stubGlobal("requestAnimationFrame", () => 0);
    const seen: (string | undefined)[] = [];
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: HTMLElement) { if (this.dataset.reply) seen.push(this.dataset.reply); });
    const area = page.querySelector(".openui-agent-thread-scroll-area")!;
    area.scrollTop = 500;
    await act(async () => on({ id: "r1", content: "![map](https://example.com/map.png)", sender: mei }));
    await act(async () => on({ id: "r2", content: "Two", sender: mei }));
    expect(seen).toEqual(["r1", "r2"]);
    // A picture further up that loads late pushes the end down.
    Object.defineProperty(area, "scrollHeight", { value: 2000, configurable: true });
    const image = page.querySelector<HTMLImageElement>('[data-reply="r1"] img[src$="map.png"]')!;
    image.dispatchEvent(new Event("load"));
    expect(seen).toEqual(["r1", "r2", "r2"]);
    await act(async () => on({ id: "r3", content: "Three", sender: mei }));
    expect(seen).toEqual(["r1", "r2", "r2", "r3"]);
    for (const resized of resizes) resized(); // the panel is opened again
    expect(seen.at(-1)).toBe("r3");
    expect(seen.length).toBeGreaterThan(4);

    area.scrollTop = 100; // the user goes back to read
    seen.length = 0;
    for (const resized of resizes) resized();
    image.dispatchEvent(new Event("load"));
    await act(async () => on({ id: "r4", content: "Four", sender: mei }));
    expect(text()).toContain("Four");
    expect(seen).toEqual([]);
    scroll.mockRestore();
  });

  it("are in view when a conversation that ends with them is opened, or catches up", async () => {
    const seen: (string | undefined)[] = [];
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: HTMLElement) { if (this.dataset.reply) seen.push(this.dataset.reply); });
    const said = (id: string): Message => ({ id, role: "assistant", content: `]]>openui:content?sender=Mei&format=text\nReply ${id}` });
    history = [question, answer, said("r1"), said("r2")];
    await show("/?thread=t", "Reply r2");
    await vi.waitFor(() => expect(seen).toEqual(["r2"]));
    history = [...history, said("r3")];
    await act(async () => on("changed"));
    await until("Reply r3");
    expect(seen).toEqual(["r2", "r3"]);
    unmount();
    history = [question, said("r1"), answer];
    seen.length = 0;
    await show("/?thread=t");
    await act(async () => { await new Promise((done) => setTimeout(done, 20)); });
    expect(seen).toEqual([]);
    scroll.mockRestore();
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

  it("show both of two answers that a history has in a row", async () => {
    history = [question, { ...answer, content: card, thought: "Ask for a number." } as Message, noted];
    await show("/?thread=t", "We have it");
    expect(text()).toContain("Leave your number");
    expect(page.querySelector(".chat-trace")!.textContent).toContain("Ask for a number.");
    expect(page.querySelectorAll(".openui-shell-thread-message-assistant")).toHaveLength(2);
    expect(page.querySelector(".chat-reply")).toBeNull();
    expect(page.querySelectorAll(".openui-shell-thread-message-user")).toHaveLength(1);
    expect([button("Which number?").disabled, button("What next?").disabled]).toEqual([true, false]);
    await act(async () => button("What next?").click());
    await until("done");
    expect(send.mock.calls[0]![0].messages.map((m) => [m.role, m.content])).toEqual([
      ["user", question.content],
      ["assistant", card],
      ["assistant", noted.content],
      ["user", "What next?"],
    ]);
  });

  it("keep an answer and what was done in it when the backend adds another", async () => {
    history = [question, { ...answer, content: card }];
    await show("/?thread=t", "Leave your number");
    await act(async () => button("Save").click());
    const saved = button("Saved");
    history = [question, { ...answer, content: card }, noted];
    await act(async () => on("changed"));
    await until("We have it");
    expect(text()).toContain("Leave your number");
    expect(button("Saved")).toBe(saved); // the same answer, not one drawn anew
    expect([button("Which number?").disabled, button("What next?").disabled]).toEqual([true, false]);
    await act(async () => on("changed"));
    expect(button("Saved")).toBe(saved);
    expect(page.querySelectorAll(".openui-shell-thread-message-assistant")).toHaveLength(2);
  });

  it("show both of two messages in one response", async () => {
    await show("/?thread=t");
    send.mockResolvedValueOnce(new Response('root = Text("first part")|root = Text("second part")'));
    const input = page.querySelector("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, "Two please");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => page.querySelector<HTMLButtonElement>(".openui-agent-thread-composer__submit-button")!.click());
    await until("second part");
    await until("first part");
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
