import { autoClose, parseExpression, split, tokenize, walkAST } from "@openuidev/lang-core";
import { EventType, type StreamProtocolAdapter } from "@openuidev/react-ui";

// The chat shows nothing of an answer until its `root = ...` line arrives, and
// a model may write that line last. Until it does, add a root of our own after
// each finished statement, listing the components no other statement uses yet.
// A later definition replaces an earlier one, so the model's root takes over.
const MARK = " // preview";
const PREVIEW_LINE = /^root = \w+\(\[[\w, ]*\]\) \/\/ preview\n?/gm;
const NAME = String.raw`\$?[A-Za-z_]\w*`;
const STATEMENT = new RegExp(String.raw`^\s*(${NAME})\s*=[^=]`);
const NOT_CODE = /^\s*(?:```|\/\/|#)/; // a code fence or a comment
const UNDECIDED = new RegExp(String.raw`^\s*(?:\$|/|\x60{1,2}|${NAME}\s*(?:=\s*\w*)?)?$`);
// Long texts that draw themselves while they arrive: shown from their first character on.
const LIVE = new RegExp(String.raw`^\s*(${NAME})\s*=\s*(?:Markdown|Mermaid|HtmlView)\(`);

// The chat holds back an answer without a root. A model that answers in Markdown gets
// an empty one, put in where its text is long enough not to be the line before a program.
const PROSE_MARK = /\nroot = \w+\(\[\]\) \/\/ preview\n/;
const PROSE_LENGTH = 60;

/** The text of an answer that is Markdown instead of a program, else null. */
export function proseOf(content: string): string | null {
  const text = content.replace(PROSE_MARK, "");
  if (/^\s*root\s*=/m.test(text)) return null;
  // Fences, comments and headings open programs and texts alike: the line after them tells.
  const first = text.split("\n").find((line) => line.trim() && !/^\s*(?:```|\/\/|#(?!#))/.test(line));
  return first === undefined || /^\s*(?:\$\w*$|\$?[A-Za-z_]\w*\s*=(?!=))/.test(first) ? null : text;
}

type Definition = { component: boolean; uses: Set<string>; reads: Set<string> };
export type PreviewLibrary = { root?: string; components: Record<string, unknown> };

export function createPreview({ root = "Col", components }: PreviewLibrary) {
  const definitions = new Map<string, Definition>();
  let statement = ""; // the statement being streamed, already passed on
  let held = ""; // a line start that may turn out to be the next statement
  let atLineStart = true;
  let skipping = false; // in a line that is not code
  let shown = "";
  let done = false;
  let opening: string | null = ""; // the answer so far, until it is a program or a text

  function define(source: string) {
    try {
      for (const { id, tokens } of split(tokenize(source))) {
        const expression = parseExpression(tokens);
        const uses = new Set<string>();
        const reads = new Set<string>(); // x of x.field: showing it before x exists shows blanks
        const loops = new Set<string>();
        walkAST(expression, (node) => {
          if (node.k === "Ref") uses.add(node.n);
          if ((node.k === "Member" || node.k === "Index") && node.obj.k === "Ref") reads.add(node.obj.n);
          if (node.k === "Comp" && node.name === "Each" && node.args[1]?.k === "Str") loops.add(node.args[1].v);
        });
        for (const name of loops) reads.delete(name);
        definitions.set(id, { component: expression.k === "Comp" && expression.name in components, uses, reads });
      }
    } catch {
      // Not a statement we can read; the renderer reports it once the answer ends.
    }
  }

  function rootLine() {
    const used = new Set([...definitions.values()].flatMap(({ uses }) => [...uses]));
    const names = [...definitions]
      .filter(([name, { component, reads }]) => component && !used.has(name) && [...reads].every((read) => definitions.has(read)))
      .map(([name]) => name);
    const line = names.length ? `root = ${root}([${names.join(", ")}])${MARK}` : "";
    if (line === shown) return "";
    shown = line;
    return line;
  }

  function accept(piece: string): string {
    const endsLine = piece.endsWith("\n");
    if (skipping) {
      skipping = !endsLine;
      return piece;
    }
    if (!atLineStart) {
      statement += piece;
      atLineStart = endsLine && !autoClose(statement.trim()).wasIncomplete;
      return piece;
    }
    held += piece;
    const start = STATEMENT.exec(held);
    if (UNDECIDED.test(held)) return "";
    const text = held;
    held = "";
    if (start) {
      if (statement) define(statement);
      statement = text;
      done = start[1] === "root";
      atLineStart = endsLine && !autoClose(text.trim()).wasIncomplete;
      const live = LIVE.exec(text)?.[1];
      if (live && !done) definitions.set(live, { component: true, uses: new Set(), reads: new Set() });
      const line = rootLine();
      return line ? `${line}\n${text}` : text;
    }
    if (!statement || NOT_CODE.test(text)) {
      skipping = !endsLine;
      return text;
    }
    statement += text; // the rest of a statement, such as `? a : b`
    atLineStart = endsLine && !autoClose(statement.trim()).wasIncomplete;
    return text;
  }

  return {
    /** The next piece of the answer, with a preview root where one is due. */
    push(delta: string): string {
      let out = "";
      for (const piece of delta.split(/(?<=\n)/)) out += done ? piece : accept(piece);
      if (opening !== null) {
        opening = statement ? null : opening + out;
        if (opening && opening.length >= PROSE_LENGTH && proseOf(opening) !== null) {
          opening = null;
          out += `\nroot = ${root}([])${MARK}\n`;
        }
      }
      return out;
    },
    /** What is still held back, plus a last preview root if the model wrote none. */
    end(): string {
      if (done || STATEMENT.exec(held)?.[1] === "root") return held;
      done = true;
      if (!statement || autoClose(statement.trim()).wasIncomplete) return held;
      define(statement);
      const line = rootLine();
      return held + (line && `\n${line}`);
    },
  };
}

/** The answer as the model wrote it, for storage and follow-up requests. */
export function withoutPreviews(content: string): string {
  if (!content.includes(MARK)) return content;
  const prose = proseOf(content);
  if (prose !== null) return prose;
  const answer = content.replace(PROSE_MARK, "").replace(PREVIEW_LINE, "");
  // Cut off before the model's own root: the preview is all there is to show.
  return /^\s*root\s*=/m.test(answer) ? answer : content;
}

/** The same events, with preview roots in the text of each message. */
export function withPreviews(adapter: StreamProtocolAdapter, library: PreviewLibrary): StreamProtocolAdapter {
  return {
    async *parse(response) {
      let preview = createPreview(library);
      let messageId = "";
      for await (const event of adapter.parse(response)) {
        if (event.type === EventType.TEXT_MESSAGE_CONTENT) {
          messageId = event.messageId;
          const delta = preview.push(event.delta);
          if (delta) yield { ...event, delta };
          continue;
        }
        const rest = preview.end();
        if (rest) yield { type: EventType.TEXT_MESSAGE_CONTENT, messageId, delta: rest };
        if (event.type === EventType.TEXT_MESSAGE_START) preview = createPreview(library);
        yield event;
      }
      const rest = preview.end();
      if (rest) yield { type: EventType.TEXT_MESSAGE_CONTENT, messageId, delta: rest };
    },
  };
}
