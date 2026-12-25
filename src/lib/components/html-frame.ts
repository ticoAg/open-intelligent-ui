// The page inside HtmlView's iframe. It is written like a page from a slow server:
// document.write feeds the browser's own streaming parser, so elements show as they
// arrive and each script runs once, when its end tag does.
const CDNS = "https://cdn.jsdelivr.net https://unpkg.com https://cdnjs.cloudflare.com https://esm.sh";
// The rules of the published library's HtmlView.
const CSP = [
  "default-src 'none'",
  `script-src 'unsafe-inline' ${CDNS}`,
  `style-src 'unsafe-inline' ${CDNS} https://fonts.googleapis.com`,
  "font-src https://fonts.gstatic.com data:",
  "img-src data: blob: https:",
  "media-src data: blob:",
  `connect-src ${CDNS}`,
  "frame-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");
const META = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}">`;

/** From the frame: it can be written to, and how tall its content is. To the frame: more of the page. */
export type FromFrame = { type: "iui-html-ready" } | { type: "iui-html-height"; height: number };
export type ToFrame = { type: "iui-html-write"; text: string; done: boolean };

const WRITER = `addEventListener("message", function (e) {
  if (e.source !== parent || !e.data || e.data.type !== "iui-html-write") return;
  e.stopImmediatePropagation();
  document.write(e.data.text);
  if (e.data.done) document.close();
});
(function () {
  var sent = 0, extra = 0, ties = 0, width = innerWidth;
  function height() { return Math.ceil(document.documentElement.getBoundingClientRect().height) - extra; }
  // Content taller than 100vh by a fixed amount grows each time the frame grows to fit it. Leave that amount to scroll.
  addEventListener("resize", function () {
    var more = height() - sent;
    ties = innerWidth === width && more > 1 ? ties + 1 : 0;
    width = innerWidth;
    if (ties > 1) { extra += more; ties = 0; }
  });
  new ResizeObserver(function () {
    if (height() === sent) return;
    sent = height();
    parent.postMessage({ type: "iui-html-height", height: sent }, "*");
  }).observe(document.documentElement);
})();
parent.postMessage({ type: "iui-html-ready" }, "*");`;

/** For srcdoc: a page that opens itself for writing and says when it has. */
export function frameDocument(scheme: "light" | "dark"): string {
  const head = `${META}<meta name="viewport" content="width=device-width,initial-scale=1"><style>:root{color-scheme:${scheme}}html,body{margin:0}body{box-sizing:border-box;font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}</style><script>${WRITER}</script>`;
  // document.open does nothing while the first page is still loading.
  return `${META}<script>addEventListener("load", function () { setTimeout(function () { document.open(); document.write(${JSON.stringify(head).replaceAll("<", "\\u003c")}); }); });</script>`;
}

type Written = { text: string; done: boolean };

/** What to send to a frame that has `written` for it to show `next`: null for nothing, "restart" when it needs a new page. */
export function nextWrite(written: Written, next: Written): ToFrame | "restart" | null {
  if (written.text === next.text && (written.done || !next.done)) return null;
  if (written.done || !next.text.startsWith(written.text)) return "restart";
  return { type: "iui-html-write", text: next.text.slice(written.text.length), done: next.done };
}

/** The finite numbers of HtmlView's data as JSON, or null when it has none. A string, so that equal data is not sent twice. */
export function pageNumbers(data: unknown): string | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const numbers = Object.entries(data).filter(([, value]) => Number.isFinite(value));
  return numbers.length ? JSON.stringify(Object.fromEntries(numbers)) : null;
}
