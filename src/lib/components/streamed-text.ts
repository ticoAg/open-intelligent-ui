import remend from "remend";

/** Text that is still being written, with its open **bold**, `code` and [links]( closed. */
export const closeMarks = (text: string) =>
  remend(text, { linkMode: "text-only", pendingInlineMarkers: true, images: false, htmlTags: false, setextHeadings: false, comparisonOperators: false, singleTilde: false, katex: false });

// What the library's Markdown takes for the line under a table's head.
const SEPARATOR = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

/** Without a last line that may become something else: a code fence, or the head of a table until the line under it comes. */
export function holdLine(text: string): string {
  const lines = text.split("\n");
  if (/^\s*`{1,3}\w*$/.test(lines.at(-1)!)) return lines.slice(0, -1).join("\n");
  if (lines.at(-1) === "") lines.pop();
  let start = lines.length;
  while (start > 0 && lines[start - 1]!.trimStart().startsWith("|")) start--;
  const rows = lines.slice(start);
  return rows.length === 1 || (rows.length === 2 && !SEPARATOR.test(rows[1]!)) ? lines.slice(0, start).join("\n") : text;
}

export type Part = { kind: "text" | "mermaid"; text: string };

/** Markdown cut at its ```mermaid blocks. The last one may still be open. */
export function splitDiagrams(markdown: string): Part[] {
  const parts: Part[] = [];
  let at = 0;
  for (const block of markdown.matchAll(/^[ \t]*```mermaid[^\n]*\n([\s\S]*?)(?:^[ \t]*```[ \t]*$|(?![\s\S]))/gm)) {
    parts.push({ kind: "text", text: markdown.slice(at, block.index) }, { kind: "mermaid", text: block[1]! });
    at = block.index + block[0].length;
  }
  return [...parts, { kind: "text" as const, text: markdown.slice(at) }].filter(({ kind, text }) => kind === "mermaid" || text.trim());
}
