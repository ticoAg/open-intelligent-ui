"use client";

import { defineComponent, useIsStreaming } from "@openuidev/react-lang";
import { useEffect, useRef, useState } from "react";
import { z } from "zod/v4";
import { useColorScheme } from "./scheme";
import { cx } from "./style";
import { useSettled } from "./use-settled";

/** No new text for this long, though the answer goes on: the diagram is finished. */
const SETTLED_MS = 400;

/** A wide drawing scrolls sideways instead of shrinking below this. */
const MIN_SCALE = 0.6;

/** The source without a Markdown fence around it. */
const unfenced = (code: string) => code.replace(/^\s*```\w*[^\S\n]*\n?/, "").replace(/\n?```\s*$/, "");

/** Redraws with every finished line. A step that cannot be drawn leaves the drawing before it. */
export function Diagram({ code, title, streaming }: { code: string; title?: string; streaming: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const scheme = useColorScheme(box);
  const source = unfenced(code);
  const settled = useSettled(source, SETTLED_MS);
  // Half a line may be valid and still wrong: "A --> Pay" on its way to "A --> Payment".
  const text = streaming && !settled ? source.slice(0, source.lastIndexOf("\n") + 1) : source;
  const [drawn, setDrawn] = useState<{ svg: string; width: number } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    void import("./mermaid-drawing")
      .then(({ draw }) => draw(text, scheme === "dark" ? "classic-dark" : "neutral"))
      .catch(() => null)
      .then((drawing) => {
        if (!active) return;
        if (drawing) setDrawn(drawing);
        setFailed(!drawing);
      });
    return () => { active = false; };
  }, [text, scheme]);

  const unreadable = failed && !streaming;
  return (
    <div ref={box} className={cx("iui-mermaid", !drawn && !unreadable && "iui-live-wait")} aria-busy={streaming || undefined}>
      {unreadable ? <pre>{source}</pre> : drawn && <div role="img" aria-label={title || "Diagram"} style={{ minWidth: drawn.width * MIN_SCALE }} dangerouslySetInnerHTML={{ __html: drawn.svg }} />}
    </div>
  );
}

export const Mermaid = defineComponent({
  name: "Mermaid",
  props: z.object({ code: z.string(), title: z.string().optional() }),
  description:
    'Diagram from Mermaid source, for flows, sequences, states, classes, data models, schedules, timelines and mind maps. One statement per line, separated by \\n. Quote labels with punctuation: A["Pay (card)"]. title is read to screen readers, not shown.',
  component: function MermaidView({ props }) {
    const streaming = useIsStreaming();
    return <Diagram code={typeof props.code === "string" ? props.code : ""} title={props.title} streaming={streaming} />;
  },
});
