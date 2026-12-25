// Puts the chat on any web page: no build step, no framework. See "Embed the chat" in the README.
// The page downloads only this file until someone opens the chat, which runs in an iframe.
(() => {
  "use strict";
  if (window.OIU) return;

  const script = document.currentScript;
  const base = new URL(".", script.src);
  const VERSION = 1; // of the messages below; src/lib/host.ts has the other side
  const ANSWER_IN = 5000; // after the chat page has loaded
  const LOAD_IN = 30000;
  const PHONE = matchMedia("(max-width: 480px), (max-height: 480px)");

  const css = `
    :host { all: initial; }
    .frame { display: block; width: 100%; height: 100%; border: 0; opacity: 0; color-scheme: light; }
    .ready .frame { opacity: 1; }
    .panel { position: relative; width: 100%; height: 100%; overflow: hidden; background: #fff; }
    .dark { background: #161616; }
    .panel:not(.ready)::before {
      content: ""; position: absolute; inset: calc(50% - 12px); width: 24px; height: 24px; box-sizing: border-box;
      border: 2px solid rgb(128 128 128 / 30%); border-top-color: rgb(128 128 128); border-radius: 50%; animation: spin 0.8s linear infinite;
    }
    @keyframes spin { to { transform: rotate(1turn); } }
    .widget .panel, .button { position: fixed; z-index: 2147483000; }
    .widget .panel {
      --room: 72px; /* for the button below */
      right: max(20px, env(safe-area-inset-right)); bottom: calc(var(--oiu-bottom, 20px) + var(--room));
      width: 400px; height: min(680px, calc(100vh - var(--oiu-bottom, 20px) - var(--room) - 20px));
      border-radius: 16px; box-shadow: 0 8px 40px rgb(0 0 0 / 18%), 0 0 0 1px rgb(0 0 0 / 6%);
    }
    .widget.alone .panel { --room: 0px; }
    .button {
      right: max(20px, env(safe-area-inset-right)); bottom: var(--oiu-bottom, 20px); width: 56px; height: 56px; padding: 0;
      display: grid; place-items: center; border: 0; border-radius: 50%; cursor: pointer;
      background: var(--oiu-color, #111); color: var(--oiu-icon-color, #fff); box-shadow: 0 4px 16px rgb(0 0 0 / 20%);
    }
    .button:focus-visible { outline: 3px solid var(--oiu-color, #111); outline-offset: 3px; }
    .button.unread::after {
      content: ""; position: absolute; top: 2px; right: 2px; width: 12px; height: 12px; border-radius: 50%;
      background: #e5484d; box-shadow: 0 0 0 2px #fff;
    }
    .button svg { grid-area: 1 / 1; width: 26px; height: 26px; }
    .button[aria-expanded="true"] svg:first-child, .button[aria-expanded="false"] svg:last-child { visibility: hidden; }
    [hidden] { display: none !important; }
    @media (max-width: 480px), (max-height: 480px) {
      .widget .panel {
        inset: 0 0 auto; width: 100%; height: 100%; border-radius: 0; box-shadow: none; box-sizing: border-box;
        padding-bottom: env(safe-area-inset-bottom);
      }
      .button[aria-expanded="true"] { display: none; }
    }
    @media (prefers-reduced-motion: no-preference) {
      .frame { transition: opacity 0.15s; }
      .widget .panel { animation: rise 0.18s ease-out; }
      @keyframes rise { from { opacity: 0; transform: translateY(12px); } }
    }`;

  function addStyle(root) {
    try {
      const sheet = new CSSStyleSheet(); // allowed by a host's style-src, unlike a <style>
      sheet.replaceSync(css);
      root.adoptedStyleSheets = [sheet];
    } catch {
      root.append(Object.assign(document.createElement("style"), { textContent: css }));
    }
  }

  const icon = (path) =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;

  /**
   * app: the page to open, e.g. "chess"; the main chat when left out.
   * target: an element (or selector) the chat fills; a button in the corner when left out.
   * button: false leaves the button out: the page opens the corner panel with open() from a control of its own.
   * getToken: returns, or resolves to, the token sent with every request; called again when the server answers 401.
   * theme: "light" (default) or "dark".
   * thread: the id of the conversation to open.
   * readOnly: shows the chat without a way to write in it or change it.
   * locale: the reader's language, e.g. "zh-CN"; the app chooses its words by it.
   * labels: { open, close, title } in that language for the button (screen readers) and the frame.
   * onEvent(name, data): "open", "close", "sent" (the backend took a message of the user's:
   * { threadId, first }, never its words), "thread" (another conversation is open: { threadId },
   * null for a new one; give it to mount as thread to open it again), "error" (a reason), "doc" (the shared document was
   * loaded or saved: { threadId, rev }), "message" (someone replied: { threadId, id }) and "action" (what an answer asked the page to do: the model wrote it, so
   * check it like any other input).
   */
  function mount({ app = "", target, getToken, theme = "light", thread, readOnly = false, locale, labels, button: withButton = true, onEvent = () => {} } = {}) {
    const words = { open: "Open chat", close: "Close chat", title: "Chat", ...labels };
    if (!/^[\w-]*$/.test(app)) throw new Error(`OIU: "${app}" is not an app name`);
    const parent = typeof target === "string" ? document.querySelector(target) : target;
    if (target !== undefined && !parent) throw new Error(`OIU: no element matches ${target}`);
    const widget = !parent;

    const host = document.createElement("div");
    // Inline, so that the page's own rules for div do not apply.
    host.style.cssText = `all:initial;display:block;${widget ? "" : "width:100%;height:100%"}`;
    const root = host.attachShadow({ mode: "open" });
    addStyle(root);
    const box = document.createElement("div");
    box.className = widget ? `widget${withButton ? "" : " alone"}` : "";
    if (!widget) box.style.height = "100%";
    const panel = document.createElement("div");
    panel.className = `panel${theme === "dark" ? " dark" : ""}`;
    panel.hidden = widget;
    box.append(panel);
    root.append(box);

    let button;
    let opener; // what had the focus before open(), where there is no button to give it back to
    if (widget && withButton) {
      button = document.createElement("button");
      button.type = "button";
      button.className = "button";
      button.innerHTML = icon("M21 12a8 8 0 0 1-8 8H4l2-3.5A8 8 0 1 1 21 12Z") + icon("M18 6 6 18M6 6l12 12");
      button.addEventListener("click", () => (panel.hidden ? open() : close()));
      box.append(button);
    }

    let frame;
    let port;
    let timer;
    let removed = false;
    let context; // what the user is looking at
    const waiting = []; // messages from before the chat was connected

    // The panel covers a phone's page and, without the button, may cover what opened it.
    const closable = () => widget && (!button || PHONE.matches);
    const send = (message) => (panel.classList.contains("ready") ? port.postMessage(message) : waiting.push(message));

    function fail(reason) {
      if (removed) return;
      console.error(`OIU: ${reason}`);
      remove();
      onEvent("error", reason);
    }

    async function receive({ data }) {
      if (data.type === "hello") {
        clearTimeout(timer);
        panel.classList.add("ready");
        if (context !== undefined) port.postMessage({ type: "context", value: context });
        for (const message of waiting.splice(0)) port.postMessage(message);
      }
      if (data.type === "close" && widget) close();
      if (data.type === "doc") onEvent("doc", data.doc);
      if (data.type === "sent") onEvent("sent", data.sent);
      if (data.type === "thread") onEvent("thread", { threadId: data.threadId });
      if (data.type === "message") {
        if (panel.hidden) button?.classList.add("unread");
        onEvent("message", data.message);
      }
      if (data.type === "action") onEvent("action", data.action);
      if (data.type === "token") {
        const from = port;
        try {
          from.postMessage({ type: "token", id: data.id, token: (await getToken?.()) ?? null });
        } catch (error) {
          console.error("OIU: getToken failed", error);
          from.postMessage({ type: "token", id: data.id, failed: true });
        }
      }
    }

    // The chat says "ready" to whoever framed it; only this page's frame, on the
    // loader's own origin, gets a private channel in return.
    function onMessage({ source, origin, data }) {
      if (!frame || source !== frame.contentWindow || origin !== base.origin) return;
      if (data?.type === "oiu:refused") {
        return fail(`${base.origin} does not accept ${location.origin}. Add it to the app's embedOrigins and build the chat again.`);
      }
      if (data?.type !== "oiu:ready") return;
      if (data.version !== VERSION) return fail(`loader.js is version ${VERSION} but the chat is version ${data.version}. Clear the cached loader.js.`);
      const channel = new MessageChannel();
      port?.close();
      port = channel.port1;
      port.onmessage = receive;
      frame.contentWindow.postMessage({ type: "oiu:init", version: VERSION, theme, thread, readOnly, locale, closable: closable() }, base.origin, [channel.port2]);
    }

    /** Loads the chat without opening it, so that it is there when it is opened. */
    function load() {
      if (frame || removed) return;
      frame = document.createElement("iframe");
      frame.className = "frame";
      frame.title = words.title;
      frame.allow = "clipboard-write; fullscreen";
      frame.src = new URL(`${app}?embed`, base).href;
      const noAnswer = () => fail(`the chat at ${frame.src} did not answer.`);
      timer = setTimeout(noAnswer, LOAD_IN);
      frame.addEventListener("load", () => {
        if (panel.classList.contains("ready")) return;
        clearTimeout(timer);
        timer = setTimeout(noAnswer, ANSWER_IN);
      });
      panel.append(frame);
    }

    // On a phone the panel covers the page: hold the page still, and keep the
    // composer above the keyboard, which shrinks only the visual viewport.
    let pageOverflow = null;
    function fit() {
      const covers = PHONE.matches && widget && !panel.hidden;
      const { style } = document.documentElement;
      if (covers && pageOverflow === null) {
        pageOverflow = style.overflow;
        style.overflow = "hidden";
      } else if (!covers && pageOverflow !== null) {
        style.overflow = pageOverflow;
        pageOverflow = null;
      }
      const view = covers ? window.visualViewport : null;
      panel.style.height = view ? `${view.height}px` : "";
      panel.style.top = view ? `${view.offsetTop}px` : "";
    }
    // Inside the chat, its frame hears Escape and says so. On the page, only a key
    // on the chat's own button, or on what opened the panel, closes it.
    function onKey(event) {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      if (event.composedPath().includes(host) || event.target === opener) close();
    }
    function onResize() {
      fit();
      if (frame) send({ type: "closable", value: closable() });
    }

    function open() {
      if (removed || !widget || !panel.hidden) return;
      load();
      opener = document.activeElement;
      panel.hidden = false;
      button?.classList.remove("unread");
      button?.setAttribute("aria-expanded", "true");
      button?.setAttribute("aria-label", words.close);
      fit();
      frame.focus();
      onEvent("open");
    }
    function close() {
      if (!widget || panel.hidden) return;
      panel.hidden = true;
      button?.setAttribute("aria-expanded", "false");
      button?.setAttribute("aria-label", words.open);
      fit();
      (button ?? opener)?.focus?.();
      onEvent("close");
    }
    function remove() {
      if (removed) return;
      removed = true;
      clearTimeout(timer);
      panel.hidden = true;
      if (widget) fit();
      port?.close();
      removeEventListener("message", onMessage);
      removeEventListener("keydown", onKey);
      PHONE.removeEventListener("change", onResize);
      window.visualViewport?.removeEventListener("resize", fit);
      window.visualViewport?.removeEventListener("scroll", fit);
      host.remove();
    }

    addEventListener("message", onMessage);
    if (widget) {
      button?.setAttribute("aria-expanded", "false");
      button?.setAttribute("aria-label", words.open);
      addEventListener("keydown", onKey);
      PHONE.addEventListener("change", onResize);
      window.visualViewport?.addEventListener("resize", fit);
      window.visualViewport?.addEventListener("scroll", fit);
      const add = () => removed || document.body.append(host);
      if (document.body) add();
      else addEventListener("DOMContentLoaded", add, { once: true });
    } else {
      parent.append(host);
      load();
    }

    return {
      load,
      open,
      close,
      remove,
      /** Sends text as the user's message, opening the chat if needed. */
      say(text) {
        open();
        send({ type: "say", text: String(text) });
      },
      /** Any JSON that says what the user is looking at. It goes to the backend with each question from now on. */
      setContext(value) {
        context = JSON.parse(JSON.stringify(value ?? null));
        if (panel.classList.contains("ready")) port.postMessage({ type: "context", value: context });
      },
    };
  }

  window.OIU = { mount };
  if (script.dataset.app !== undefined) mount({ app: script.dataset.app });
})();
