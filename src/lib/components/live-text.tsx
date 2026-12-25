"use client";

import { library as base } from "@openuidev/intelligent-ui-library";
import { useIsStreaming } from "@openuidev/react-lang";
import { Diagram } from "./mermaid";
import { closeMarks, holdLine, splitDiagrams } from "./streamed-text";

const { Markdown: BaseMarkdown, Text: BaseText } = base.components;
// Either is missing when an app's build leaves it out; live.ts then does not use ours.
const MarkdownView = BaseMarkdown?.component!;
const TextView = BaseText?.component!;

/** The library's Markdown, without half-written marks while it streams, and with ```mermaid blocks drawn. */
export const Markdown = {
  ...BaseMarkdown!,
  component: function LiveMarkdown(props: Parameters<typeof MarkdownView>[0]) {
    const streaming = useIsStreaming();
    const text = typeof props.props.text === "string" ? props.props.text : "";
    const parts = splitDiagrams(text);
    const view = (part: string, last: boolean) => <MarkdownView {...props} props={{ ...props.props, text: streaming && last ? closeMarks(holdLine(part)) : part }} />;
    if (!parts.some((part) => part.kind === "mermaid")) return view(text, true);
    return (
      <div className="iui-prose">
        {parts.map((part, i) => <div key={i}>{part.kind === "mermaid" ? <Diagram code={part.text} streaming={streaming} /> : view(part.text, i === parts.length - 1)}</div>)}
      </div>
    );
  },
};

/** The library's Text, without half-written marks while it streams. */
export const Text = {
  ...BaseText!,
  component: function LiveText(props: Parameters<typeof TextView>[0]) {
    const streaming = useIsStreaming();
    const { text } = props.props;
    if (!streaming) return <TextView {...props} />;
    const closed = typeof text === "string" ? closeMarks(text) : Array.isArray(text) ? text.map((part) => (typeof part === "string" ? closeMarks(part) : part)) : text;
    return <TextView {...props} props={{ ...props.props, text: closed }} />;
  },
};
