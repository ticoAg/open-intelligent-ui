// @vitest-environment happy-dom
import { library as baseLibrary } from "@openuidev/intelligent-ui-library";
import { defineComponent } from "@openuidev/react-lang";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod/v4";
import type { AppOptions } from "./chat-app";
import type { ThreadStore } from "./chat-backend";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The chat in a page that embeds it: what it tells that page, and what that page's choices change.
describe("a chat for a host page", () => {
  let page: HTMLElement;
  let unmount = () => {};
  const threadInHost = vi.fn();
  const sent: unknown[] = [];
  const posted = vi.fn(async (..._: unknown[]) => new Response("ok"));
  const until = (check: () => void) => vi.waitFor(() => act(async () => check()));
  const missing = () => Object.assign(new Error("restStorage: GET /threads/get/gone failed: 404 Not Found"), {});

  async function show(address: string, stored: Partial<ThreadStore["thread"]> = {}, options: Partial<AppOptions> = {}) {
    window.history.replaceState(null, "", address);
    vi.resetModules(); // host.ts reads the address once
    vi.doMock("./host", async (original) => ({ ...(await original<object>()), threadInHost }));
    const { Chat, defineApp } = await import("./chat-app");
    const { useChatFetch, useThreadId } = await import("./chat-context");
    const Ask = defineComponent({
      name: "Contact",
      props: z.object({}),
      description: "Sends what the user typed.",
      component: function Contact() {
        const id = useThreadId();
        const send = useChatFetch();
        return <button onClick={() => void send("/contact", { method: "POST", body: id })}>Send to {id}</button>;
      },
    });
    const thread: ThreadStore["thread"] = {
      listThreads: async () => ({ threads: [{ id: "t", title: "Old talk", createdAt: "2026-01-01" }] }),
      getMessages: async (id) => {
        if (id === "gone") throw missing();
        if (id === "down") throw new Error("restStorage: GET /threads/get/down failed: 503 Unavailable");
        return [{ id: "q", role: "user", content: "hi" }, { id: "a", role: "assistant", content: "root = Col([Contact()])" }];
      },
      createThread: async () => ({ id: "new", title: "New", createdAt: "2026-01-02" }),
      updateThread: vi.fn(), deleteThread: vi.fn(), ...stored,
    };
    const app = defineApp({
      id: "host", name: "Help", welcome: "How can we help?", starters: [{ displayText: "Start", prompt: "Start" }],
      library: baseLibrary.extend({ components: { add: [Ask] } }),
      backend: {
        fetch: posted as unknown as typeof fetch,
        storage: { thread },
        llm: { send: async (request) => { sent.push(request.threadId); return new Response(null, { status: 204 }); }, streamProtocol: { async *parse() {} } },
      },
      ...options,
    });
    page = document.body.appendChild(document.createElement("div"));
    const root = createRoot(page);
    await act(async () => root.render(<Chat app={app} />));
    unmount = () => act(() => root.unmount());
  }

  beforeEach(() => {
    sent.length = 0;
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  });
  afterEach(() => { unmount(); vi.clearAllMocks(); vi.unstubAllGlobals(); vi.doUnmock("./host"); document.body.replaceChildren(); });

  it("opens the conversation the page names, and gives components its id and the backend's fetch", async () => {
    await show("/?thread=t");
    await until(() => expect(page.textContent).toContain("Send to t"));
    expect(threadInHost.mock.calls).toEqual([["t"]]);
    await act(async () => [...page.querySelectorAll("button")].find((b) => b.textContent === "Send to t")!.click());
    expect(posted).toHaveBeenCalledWith("/contact", { method: "POST", body: "t" });
  });

  it("starts a new conversation when the named one is gone, and says so", async () => {
    await show("/?thread=gone");
    await until(() => expect(page.textContent).toContain("How can we help?"));
    expect(threadInHost.mock.calls).toEqual([[null]]);
    expect(page.textContent).not.toContain("Something went wrong");
    await act(async () => [...page.querySelectorAll("button, [role=button]")].find((b) => b.textContent?.includes("Start"))!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await until(() => expect(sent).toEqual(["new"]));
    expect(threadInHost.mock.calls).toEqual([[null], ["new"]]);
  });

  it("keeps the named conversation when loading it fails for another reason", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await show("/?thread=down");
    await until(() => expect(page.textContent).toContain("Something went wrong"));
    expect(threadInHost.mock.calls).toEqual([["down"]]);
  });

  it("can do without a list of conversations and without deleting them", async () => {
    await show("/?thread=t", {}, { threadList: false, deleteThreads: false });
    await until(() => expect(page.textContent).toContain("Send to t"));
    const shell = page.querySelector(".chat-shell")!;
    expect([shell.hasAttribute("data-single"), shell.hasAttribute("data-keep")]).toEqual([true, true]);
  });
});

// A narrow chat mounts twice: what the host said to the first mount goes with neither lost nor repeated.
describe("a chat in the loader's frame", () => {
  const parent = { postMessage: vi.fn() };
  const own = window.parent;
  let unmount = () => {};
  beforeEach(() => {
    window.history.replaceState(null, "", "/?embed");
    Object.defineProperty(window, "parent", { value: parent, configurable: true });
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  });
  afterEach(() => {
    unmount();
    Object.defineProperty(window, "parent", { value: own, configurable: true });
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it("sends what the host said before the chat was mounted again, once", async () => {
    vi.resetModules();
    const { Chat, defineApp } = await import("./chat-app");
    const send = vi.fn(async (_: unknown) => new Response(null, { status: 204 }));
    let arrive = () => {};
    const history = new Promise<void>((resolve) => { arrive = resolve; });
    const thread: ThreadStore["thread"] = {
      listThreads: async () => ({ threads: [] }),
      getMessages: async () => { await history; return []; }, // the named conversation is still on its way
      createThread: vi.fn(), updateThread: vi.fn(), deleteThread: vi.fn(),
    };
    const app = defineApp({
      id: "host", name: "Help", welcome: "How can we help?", starters: [], library: baseLibrary,
      backend: { storage: { thread }, llm: { send, streamProtocol: { async *parse() {} } } },
    });
    async function mount() {
      const root = createRoot(document.body.appendChild(document.createElement("div")));
      await act(async () => root.render(<Chat app={app} />));
      unmount = () => act(() => root.unmount());
      // The loader answers "ready" with a new channel each time.
      const port = { onmessage: undefined as ((event: { data: unknown }) => void) | undefined, postMessage: vi.fn() };
      const data = { type: "oiu:init", version: 1, thread: "t" };
      await act(async () => void window.dispatchEvent(Object.assign(new Event("message"), { source: parent, origin: window.location.origin, data, ports: [port] })));
      return (text: string) => act(async () => port.onmessage!({ data: { type: "say", text } }));
    }
    const say = await mount();
    await say("How do I get there?");
    expect(send).not.toHaveBeenCalled();
    unmount();
    await mount();
    await act(async () => arrive());
    await vi.waitFor(() => expect(send).toHaveBeenCalled());
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(send.mock.calls.map(([request]) => (request as { messages: { content: string }[] }).messages.map((m) => m.content))).toEqual([["How do I get there?"]]);
  });
});

describe("the browser's own store", () => {
  it("says a conversation it does not have is missing", async () => {
    const saved = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => void saved.set(key, value), removeItem: (key: string) => void saved.delete(key) });
    const { localChatStorage } = await import("./chat-storage");
    const { thread } = localChatStorage("x");
    await expect(thread.getMessages("gone")).rejects.toMatchObject({ status: 404 });
    const made = await thread.createThread({ id: "q", role: "user", content: "hi" });
    expect(await thread.getMessages(made.id)).toHaveLength(1);
    vi.unstubAllGlobals();
  });
});
