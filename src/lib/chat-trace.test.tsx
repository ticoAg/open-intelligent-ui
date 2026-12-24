// @vitest-environment happy-dom
import { library } from "@openuidev/intelligent-ui-library";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const item = (item: object) => ({ type: "response.output_item.added", item });
const call = (id: string, extra: object = {}) => item({ type: "function_call", id, call_id: id, name: "find_order", ...extra });
const result = (id: string, extra: object = {}) => item({ type: "function_call_output", id: `${id}-out`, call_id: id, output: "raw result", ...extra });
const text = (delta: string) => ({ type: "response.output_text.delta", item_id: "m", delta });

describe("thinking and tool calls", () => {
  let page: HTMLElement;
  let unmount = () => {};
  let stream: ReadableStreamDefaultController<Uint8Array>;
  const encoder = new TextEncoder();
  const emit = (...events: object[]) => act(async () => {
    for (const event of events) stream.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
    await new Promise((resolve) => setTimeout(resolve, 40));
  });
  const end = (error?: Error) => act(async () => {
    if (error) stream.error(error);
    else stream.close();
    await new Promise((resolve) => setTimeout(resolve, 40));
  });
  const trace = () => page.querySelector<HTMLDetailsElement>(".chat-trace")!;
  const states = () => [...page.querySelectorAll<HTMLElement>(".chat-tool")].map((row) => row.dataset.state);
  const rows = () => [...page.querySelectorAll(".chat-tool")].map((row) => row.textContent);
  const until = (check: () => void) => vi.waitFor(() => act(async () => check()));
  const press = (element: Element) => act(async () => (element as HTMLElement).click());

  async function show(address: string) {
    window.history.replaceState(null, "", address);
    vi.resetModules(); // host.ts reads the address once
    const { Chat, defineApp } = await import("./chat-app");
    const { httpBackend } = await import("./chat-backend");
    const { openAIResponses } = await import("./chat-format");
    const app = defineApp({
      id: "trace", name: "Test", welcome: "Hi", library,
      backend: httpBackend({ url: "/chat", format: openAIResponses }),
      starters: [{ displayText: "Ask", prompt: "Where is my order?" }],
    });
    page = document.body.appendChild(document.createElement("div"));
    const root = createRoot(page);
    await act(async () => root.render(<Chat app={app} />));
    unmount = () => act(() => root.unmount());
  }

  async function ask() {
    await show("/");
    await until(() => expect(page.textContent).toContain("Ask"));
    await press([...page.querySelectorAll("button, [role=button]")].find((b) => b.textContent?.includes("Ask"))!);
    await until(() => expect(stream).toBeDefined());
  }

  beforeEach(() => {
    // Node's own localStorage is off by default and hides the page's.
    const saved = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => void saved.set(key, value),
      removeItem: (key: string) => void saved.delete(key),
    });
    stream = undefined as never;
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => new Response(new ReadableStream({
      start(controller) {
        stream = controller;
        init.signal?.addEventListener("abort", () => { try { controller.error(new DOMException("aborted", "AbortError")); } catch {} });
      },
    })));
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => { unmount(); vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

  it("are open while the answer is on the way, fold once it is complete, and stay as the reader left them", async () => {
    await ask();
    await emit({ type: "response.reasoning_text.delta", delta: "Let me " });
    await emit({ type: "response.reasoning_text.delta", delta: "check." });
    await until(() => expect(trace().textContent).toContain("Let me check."));
    await emit(call("a", { title: "Looking up your order" }));
    await until(() => expect(states()).toEqual(["running"]));
    expect([trace().open, trace().querySelector("summary")!.textContent]).toEqual([true, "Thinking…"]);
    expect(rows()).toEqual(["Looking up your order"]);
    await emit(result("a", { title: "Found your order", summary: "Arrives tomorrow" }), call("b"));
    await emit(result("b", { status: "failed" }), text('root = Text("It arrives'));
    await until(() => expect(states()).toEqual(["done", "failed"]));
    expect(rows()).toEqual(["Found your orderArrives tomorrow", "Find order failed"]);
    expect([trace().open, trace().querySelector("summary")!.textContent]).toEqual([true, "Reasoning"]);
    expect(page.textContent).not.toContain("raw result");
    await emit(text(' tomorrow.")'));
    await end();
    await until(() => expect(trace().open).toBe(false));
    await press(trace().querySelector("summary")!);
    expect(trace().open).toBe(true);

    // Loaded again, it is folded and still has the calls' own words.
    unmount();
    const id = JSON.parse(localStorage.getItem("trace:v2:threads")!)[0].id;
    await show(`/?thread=${id}`);
    await until(() => expect(rows()).toEqual(["Found your orderArrives tomorrow", "Find order failed"]));
    expect(trace().open).toBe(false);
  });

  it("leave nothing going on when the reader stops the answer", async () => {
    await ask();
    await emit(call("a"));
    await until(() => expect(states()).toEqual(["running"]));
    await press(page.querySelector(".openui-agent-thread-composer__submit-button")!);
    await until(() => expect(states()).toEqual(["failed"]));
    expect(trace().open).toBe(false);
  });

  it("leave nothing going on when the connection is lost or the answer fails", async () => {
    await ask();
    await emit(call("a"));
    await end(new Error("lost"));
    await until(() => expect(states()).toEqual(["failed"]));
  });

  it("leave nothing going on after an error event", async () => {
    await ask();
    await emit(call("a"), { type: "error", message: "No luck" });
    await until(() => expect(states()).toEqual(["failed"]));
    expect(page.textContent).toContain("No luck");
  });

  it("are not there when the model neither thought nor called a tool", async () => {
    await ask();
    await emit(text('root = Text("Hello")'));
    await end();
    await until(() => expect(page.textContent).toContain("Hello"));
    expect(page.querySelector(".chat-trace")).toBeNull();
  });
});
