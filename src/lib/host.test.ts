import { afterEach, describe, expect, it, vi } from "vitest";
import { mayEmbed, stateIn } from "./host";
import { signedFetch } from "./signed-fetch";

afterEach(() => vi.unstubAllGlobals());

describe("sites that may embed the chat", () => {
  const chat = "https://chat.example.com";
  it.each([
    [chat, "", true],
    ["https://shop.example.com", "", false],
    ["https://shop.example.com", "https://blog.example.com, https://shop.example.com/", true],
    ["https://shop.example.com.evil.com", "https://shop.example.com", false],
    ["http://shop.example.com", "https://shop.example.com", false],
    ["https://anyone.com", "*", true],
    ["null", "null", false], // a sandboxed page or a file
  ])("%s with the list %j: %s", (origin, list, allowed) => {
    expect(mayEmbed(origin, chat, list.split(","))).toBe(allowed);
  });
});

describe("a page opened on its own", () => {
  it.each([
    ["", null, false, null],
    ["?thread=a%20b&readonly", "a b", true, null],
    ["?thread=&readonly=1&locale=zh-CN", null, true, "zh-CN"],
  ])("%s", (search, thread, readOnly, locale) => {
    expect(stateIn(search)).toEqual({ theme: "light", closable: false, thread, readOnly, locale });
  });
});

describe("requests with the host's token", () => {
  /** A server that takes only the given token, and a host that hands out these in turn. */
  function setup(accepted: string, ...tokens: (string | null | Error)[]) {
    const seen: (string | null)[] = [];
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      const sent = new Headers(init.headers).get("authorization");
      seen.push(sent);
      return new Response(String(init.body), { status: sent === `Bearer ${accepted}` ? 200 : 401 });
    });
    const ask = vi.fn(async () => {
      const token = tokens.shift() ?? null;
      if (token instanceof Error) throw token;
      return token;
    });
    return { seen, ask, send: signedFetch(ask) };
  }
  const post = { method: "POST", body: "hi", headers: { "x-app": "1" } };

  it("asks once and keeps the token", async () => {
    const { ask, send, seen } = setup("a", "a");
    await Promise.all([send("/chat", post), send("/chat", post)]);
    expect((await send("/chat", post)).status).toBe(200);
    expect([ask.mock.calls.length, seen]).toEqual([1, ["Bearer a", "Bearer a", "Bearer a"]]);
  });

  it("renews an expired token once for all requests, and sends them again", async () => {
    const { ask, send } = setup("new", "old", "new");
    const responses = await Promise.all([send("/a", post), send("/b", post)]);
    expect(responses.map((r) => r.status)).toEqual([200, 200]);
    expect(await responses[0].text()).toBe("hi");
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("gives the 401 back when a new token does not help", async () => {
    const { ask, send } = setup("never", "old", "new");
    expect((await send("/a", post)).status).toBe(401);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("sends no header without a token, and does not retry", async () => {
    const { seen, send } = setup("a", null);
    expect((await send("/a", post)).status).toBe(401);
    expect(seen).toEqual([null]);
  });

  it("asks again after the host failed", async () => {
    const { send } = setup("a", new Error("offline"), "a");
    await expect(send("/a", post)).rejects.toThrow("offline");
    expect((await send("/a", post)).status).toBe(200);
  });
});

describe("a chat that mounts twice", () => {
  it("asks for the token again on the channel that replaced the first", async () => {
    vi.resetModules();
    const parent = { postMessage: vi.fn() };
    const page = Object.assign(new EventTarget(), { parent, location: { search: "?embed", origin: "https://chat.example.com" } });
    vi.stubGlobal("window", page);
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => new Response(new Headers(init.headers).get("authorization")));
    const { connectHost, hostFetch } = await import("./host");

    /** The loader's answer to "ready": a port that notes the token requests it gets. */
    function connect(answer: boolean) {
      const asked: number[] = [];
      const port = {
        onmessage: undefined as ((event: { data: unknown }) => void) | undefined,
        postMessage(message: { type: string; id: number }) {
          if (message.type !== "token") return;
          asked.push(message.id);
          if (answer) port.onmessage?.({ data: { type: "token", id: message.id, token: "a" } });
        },
      };
      const data = { type: "oiu:init", version: 1 };
      page.dispatchEvent(Object.assign(new Event("message"), { source: parent, origin: "https://chat.example.com", data, ports: [port] }));
      return asked;
    }

    const disconnect = connectHost();
    const response = hostFetch("/threads/get");
    const lost = connect(false);
    await vi.waitFor(() => expect(lost).toHaveLength(1));
    disconnect?.();
    connectHost();
    expect(connect(true)).toEqual(lost);
    expect(await (await response).text()).toBe("Bearer a");
  });
});

describe("Escape in the chat", () => {
  it("asks the host to close the panel, unless the key was for something else", async () => {
    vi.resetModules();
    const parent = { postMessage: vi.fn() };
    const page = Object.assign(new EventTarget(), { parent, location: { search: "?embed", origin: "https://chat.example.com" } });
    vi.stubGlobal("window", page);
    const { connectHost } = await import("./host");
    const disconnect = connectHost();
    const port = { postMessage: vi.fn() };
    page.dispatchEvent(Object.assign(new Event("message"), { source: parent, origin: "https://chat.example.com", data: { type: "oiu:init", version: 1 }, ports: [port] }));
    port.postMessage.mockClear();

    const press = (key: string, more: object = {}, used = false) => {
      const event = Object.assign(new Event("keydown", { cancelable: true }), { key, isComposing: false, keyCode: 27, ...more });
      if (used) event.preventDefault(); // a menu or a dialog closed on it
      page.dispatchEvent(event);
    };
    press("Enter");
    press("Escape", { isComposing: true });
    press("Escape", { keyCode: 229 });
    press("Escape", {}, true);
    expect(port.postMessage).not.toHaveBeenCalled();
    press("Escape");
    expect(port.postMessage.mock.calls).toEqual([[{ type: "close" }]]);
    disconnect?.();
  });
});

describe("what the host says for the user", () => {
  async function host() {
    vi.resetModules();
    const parent = { postMessage: vi.fn() };
    const page = Object.assign(new EventTarget(), { parent, location: { search: "?embed", origin: "https://chat.example.com" } });
    vi.stubGlobal("window", page);
    const chat = await import("./host");
    /** The loader's answer to "ready", with the port that says things. */
    function init() {
      const port = { onmessage: undefined as ((event: { data: unknown }) => void) | undefined, postMessage: vi.fn() };
      page.dispatchEvent(Object.assign(new Event("message"), { source: parent, origin: "https://chat.example.com", data: { type: "oiu:init", version: 1 }, ports: [port] }));
      return (text: string) => port.onmessage!({ data: { type: "say", text } });
    }
    const sent: string[] = [];
    let done = () => {};
    const send = () => chat.sendSaid((text) => { sent.push(text); return new Promise<void>((resolve) => { done = resolve; }); });
    const finish = async () => { done(); await Promise.resolve(); await Promise.resolve(); };
    return { ...chat, init, sent, send, finish };
  }

  it("waits for the components that replace those that heard it, and is sent once", async () => {
    const { connectHost, init, sent, send, finish } = await host();
    const first = connectHost()!;
    init()("How do I get there?");
    first(); // unmounted before it could send
    connectHost();
    send();
    expect(sent).toEqual([]); // the loader closes the old channel: wait for the new one
    init();
    send();
    send();
    expect(sent).toEqual(["How do I get there?"]);
    await finish();
    send();
    expect(sent).toEqual(["How do I get there?"]);
  });

  it("goes one at a time, and a mount that comes in between sends nothing again", async () => {
    const { connectHost, init, sent, send, finish } = await host();
    const first = connectHost()!;
    const say = init();
    say("one");
    say("two");
    send();
    first();
    connectHost();
    init();
    send();
    expect(sent).toEqual(["one"]);
    await finish();
    send();
    expect(sent).toEqual(["one", "two"]);
  });
});
