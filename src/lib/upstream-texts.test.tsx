// @vitest-environment happy-dom
import { library } from "@openuidev/intelligent-ui-library";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chineseTexts, defaultTexts } from "./chat-texts";
import { translateUpstream } from "./upstream-texts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const tick = () => new Promise((resolve) => setTimeout(resolve, 10));

describe("OpenUI's own words", () => {
  afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); });

  it("are replaced where OpenUI writes them, also when they change, and nowhere else", async () => {
    document.body.innerHTML = `
      <div class="openui-agent-thread-messages"><p>Cancel</p><button aria-label="Send message">Start</button></div>
      <button class="openui-agent-thread-composer__submit-button" aria-label="Send message"></button>
      <div class="openui-intelligent-timer"><div class="openui-intelligent-timer-actions"><button><span>Start</span></button></div></div>`;
    const submit = document.querySelector("[class$=submit-button]")!;
    const timer = document.querySelector(".openui-intelligent-timer-actions span")!;
    const stop = translateUpstream(chineseTexts, document.body)!;
    expect([submit.getAttribute("aria-label"), timer.textContent]).toEqual(["发送", "开始"]);
    submit.setAttribute("aria-label", "Cancel message");
    timer.firstChild!.nodeValue = "Pause";
    await tick();
    expect([submit.getAttribute("aria-label"), timer.textContent]).toEqual(["停止", "暂停"]);
    const dialog = document.body.appendChild(document.createElement("div"));
    dialog.className = "openui-agent-rename-dialog";
    dialog.innerHTML = '<h2>Rename chat</h2><input aria-label="Chat title" placeholder="Chat title"><button>Cancel</button>';
    await tick();
    expect(dialog.textContent).toBe("重命名聊天取消");
    expect(dialog.querySelector("input")!.getAttribute("placeholder")).toBe("聊天标题");
    expect(document.querySelector(".openui-agent-thread-messages")!.innerHTML).toBe('<p>Cancel</p><button aria-label="Send message">Start</button>');
    stop();
  });

  it("stay when the app has no others", () => {
    expect(translateUpstream(defaultTexts, document.body)).toBeUndefined();
  });

  it("follow the locale of the page", async () => {
    window.history.replaceState(null, "", "/?locale=zh-CN");
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    vi.resetModules(); // host.ts reads the address once
    const { Chat, defineApp } = await import("./chat-app");
    const app = defineApp({
      id: "locale", name: "Help", welcome: "How can we help?", library, starters: [],
      backend: { llm: { send: vi.fn(), streamProtocol: { async *parse() {} } }, storage: { thread: { listThreads: async () => ({ threads: [] }), getMessages: async () => [], createThread: vi.fn(), updateThread: vi.fn(), deleteThread: vi.fn() } } },
      localize: (locale) => (locale.startsWith("zh") ? { welcome: "需要什么帮助？", texts: chineseTexts } : {}),
    });
    const page = document.body.appendChild(document.createElement("div"));
    const root = createRoot(page);
    await act(async () => root.render(<Chat app={app} />));
    await vi.waitFor(() => act(async () => expect(page.textContent).toContain("需要什么帮助？")));
    expect(page.querySelector(".chat-shell")!.getAttribute("lang")).toBe("zh-CN");
    expect(page.querySelector("textarea")!.placeholder).toBe("想问什么…");
    expect(page.querySelector('[aria-label="发送"]')).not.toBeNull();
    expect(document.querySelector('[aria-label="Send"], [aria-label="Send message"]')).toBeNull();
    await act(() => root.unmount());
  });
});
