"use client";

import { defineComponent, useIsStreaming } from "@openuidev/react-lang";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod/v4";
import { frameDocument, nextWrite, pageNumbers, type FromFrame } from "./html-frame";
import { useColorScheme } from "./scheme";
import { cx } from "./style";
import { useSettled } from "./use-settled";

const MIN_HEIGHT = 80;
const MAX_HEIGHT = 2400;
const START_HEIGHT = 360; // while the page is written, so that 100vh in it means something
const BORDER = 2;
/** A page that ends like this and gets no more text for this long is finished, though the answer goes on. */
const PAGE_END = /<\/(?:script|html)>\s*$/i;
const SETTLED_MS = 800;
const clamp = (height: number) => Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, height));

function HtmlFrame({ html, height, title, data, streaming }: { html: string; height?: unknown; title?: string; data?: unknown; streaming: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const scheme = useColorScheme(box);
  const [mounted, setMounted] = useState(false); // the frame may only load once we listen to it
  const [run, setRun] = useState(0);
  const [ready, setReady] = useState(0);
  const [content, setContent] = useState(0);
  const written = useRef<{ text: string; done: boolean } | null>(null);
  const page = useMemo(() => frameDocument(scheme), [scheme]);
  // A backslash at the end may be the first half of an escape, such as \n.
  const text = streaming ? html.replace(/\\$/, "") : html;

  const settled = useSettled(text, SETTLED_MS);
  const done = !streaming || (settled && PAGE_END.test(text));

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow) return;
      const data = event.data as FromFrame | null;
      if (data?.type === "iui-html-ready") {
        written.current = { text: "", done: false };
        setReady((n) => n + 1);
      } else if (data?.type === "iui-html-height" && Number.isFinite(data.height)) setContent(data.height);
    };
    window.addEventListener("message", onMessage);
    setMounted(true);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    if (!written.current) return;
    const next = { text, done };
    const message = nextWrite(written.current, next);
    if (!message) return;
    if (message === "restart") {
      written.current = null;
      setRun((n) => n + 1);
      return;
    }
    frame.current?.contentWindow?.postMessage(message, "*"); // a sandboxed frame has no origin to name
    written.current = next;
  }, [text, done, ready]);

  // After the effect above, so that a finished page listens. One that waits for a script gets them again once it has loaded.
  const numbers = pageNumbers(data);
  const sendNumbers = useCallback(() => {
    if (done && numbers) frame.current?.contentWindow?.postMessage(JSON.parse(numbers), "*");
  }, [done, numbers]);
  useEffect(sendNumbers, [sendNumbers, ready]);

  const fixed = typeof height === "number" && height > 0 ? clamp(height) : null;
  const fitted = content > 0 ? clamp(content + BORDER) : START_HEIGHT;
  return (
    <div ref={box} className={cx("iui-html", streaming && !content && "iui-live-wait")} style={{ height: fixed ?? (streaming ? Math.max(START_HEIGHT, fitted) : fitted) }} aria-busy={streaming || undefined}>
      {mounted && <iframe key={`${scheme}-${run}`} ref={frame} title={title || "Interactive view"} sandbox="allow-scripts" srcDoc={page} onLoad={sendNumbers} referrerPolicy="no-referrer" loading="lazy" />}
    </div>
  );
}

/** Takes the place of the published library's HtmlView, which shows nothing until the whole answer has arrived. */
export const HtmlView = defineComponent({
  name: "HtmlView",
  props: z.object({ html: z.string(), height: z.number().optional(), title: z.string().optional(), data: z.record(z.string(), z.number()).optional() }),
  description:
    "Sandboxed HTML page with inline JS, for games and canvas. Shown while it is written: put a short <style> first, then the elements, then the <script>. No network except script CDNs. Keep controls inside the html or explicitly pass numeric data as the fourth argument, e.g. {level: $level}. Listen for message events from parent and read event.data.level. Fits its content unless height is set.",
  component: function HtmlViewView({ props }) {
    const streaming = useIsStreaming();
    return <HtmlFrame html={typeof props.html === "string" ? props.html : ""} height={props.height} title={props.title} data={props.data} streaming={streaming} />;
  },
});
