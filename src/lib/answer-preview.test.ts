import { createParser, type LibraryJSONSchema } from "@openuidev/lang-core";
import { EventType, type StreamProtocolAdapter } from "@openuidev/react-ui";
import { describe, expect, it } from "vitest";
import { toolPrograms } from "@/app/gallery/tool-programs";
import spec from "@/generated/spec.json";
import { createPreview, proseOf, withoutPreviews, withPreviews } from "./answer-preview";

const library = { root: spec.root, components: spec.components };
const parser = createParser(spec.schema as unknown as LibraryJSONSchema);

function stream(source: string, size: number) {
  const preview = createPreview(library);
  let out = "";
  for (let i = 0; i < source.length; i += size) out += preview.push(source.slice(i, i + size));
  return out + preview.end();
}
// The parser reuses a statement's tree wherever it is named. Write each tree
// once and then its number: spelled out in full, one example is 36 MB.
function parsed(text: string) {
  const seen = new Map<unknown, number>();
  return JSON.stringify(parser.parse(text).root, (_, value) => {
    if (!value || typeof value !== "object") return value;
    if (seen.has(value)) return `#${seen.get(value)}`;
    seen.set(value, seen.size);
    return value;
  });
}
const roots = (text: string) => text.split("\n").filter((line) => line.startsWith("root = "));
const rootLast = (code: string) => {
  const lines = code.trim().split("\n");
  const at = lines.findIndex((line) => line.startsWith("root ="));
  return [...lines.slice(0, at), ...lines.slice(at + 1), lines[at]].join("\n");
};

describe("answer preview", () => {
  it.each(toolPrograms.map((p) => [p.example, p.code] as const))("%s: only a late root gets previews, and the answer stays the same", (_, code) => {
    const late = rootLast(code);
    for (const size of [1, 4, 37, late.length]) {
      expect(stream(code, size)).toBe(code);
      const out = stream(late, size);
      if (late !== code.trim()) expect(roots(out).length).toBeGreaterThan(1);
      expect(withoutPreviews(out)).toBe(late);
      expect(parsed(out)).toBe(parsed(late));
    }
  });

  it("lists finished components that no other statement uses, and skips data and loop templates", () => {
    const source = [
      "$n = 1", 'a = Text("A")', 'rows = [{name: "x"}]', 'row = Text(r.name)', 'list = Col(@Each(rows, "r", row))',
      'pick = $n == 1', '  ? "one" : "two"', 'b = Text("B\nc = Text(1)")', "box = Card([a, b])", "root = Col([box, list])",
    ].join("\n");
    for (const size of [1, 5, 1000]) {
      expect(roots(stream(source, size))).toEqual([
        "root = Col([a]) // preview", "root = Col([a, list]) // preview", "root = Col([a, list, b]) // preview",
        "root = Col([list, box]) // preview", "root = Col([box, list])",
      ]);
    }
  });

  it("copes with fences, comments and prose around the program", () => {
    const source = "Here's the plan:\n\n```openui-lang\n// it's a note\na = Text(\"A\")\n# don't stop\nb = Text(\"B\")\nroot = Col([a, b])\n```";
    for (const size of [1, 3, 1000]) {
      const out = stream(source, size);
      expect(roots(out)[0]).toBe("root = Col([a]) // preview");
      expect(withoutPreviews(out)).toBe(source);
    }
  });

  it("shows a component that draws while it streams from its start, in the place it will have", () => {
    const source = 'a = Text("A")\nm = Mermaid("flowchart TD\\n  A --> B")\nb = Text("B")\nroot = Col([a, m, b])';
    for (const size of [1, 4, 1000]) {
      expect(roots(stream(source, size))).toEqual(["root = Col([a, m]) // preview", "root = Col([a, m, b]) // preview", "root = Col([a, m, b])"]);
      expect(withoutPreviews(stream(source, size))).toBe(source);
    }
    const partial = parser.parse(stream('h = HtmlView("<p>Hel', 1)).root!;
    expect(JSON.stringify(partial)).toContain("<p>Hel");
  });

  it("leaves a root that is a live component, or only a name, alone", () => {
    for (const source of ['root = Markdown("Hi")', 'main = Col([])\nroot = main']) {
      for (const size of [1, 1000]) expect(roots(stream(source, size)).at(-1)).toBe(source.split("\n").at(-1));
    }
  });

  it("lets a Markdown answer show while it streams, and gives its text back unchanged", () => {
    const text = "## Lisbon\n\nStart in Alfama, the old quarter, and take tram 28 up the hill to the castle.\n\nx = 1 is not a program.\n";
    for (const size of [1, 4, 1000]) {
      const out = stream(text, size);
      expect(roots(out)).toEqual(size === 1000 ? [] : ["root = Col([]) // preview"]); // nothing to stream when it comes at once
      expect(out.indexOf("root =")).toBeLessThan(80);
      expect(proseOf(out)).toBe(text);
      expect(withoutPreviews(out)).toBe(text);
    }
    const both = `${text}\na = Text("A")\nroot = Col([a])`;
    expect(withoutPreviews(stream(both, 4))).toBe(both);
    expect(proseOf(stream(both, 4))).toBeNull();
  });

  it("keeps the preview when the answer ends without a root", () => {
    const out = stream('a = Text("A")\nb = Text("B")', 3);
    expect(roots(out).at(-1)).toBe("root = Col([a, b]) // preview");
    expect(withoutPreviews(out)).toBe(out);
    expect(roots(stream('a = Text("A")\nb = Text("B', 3))).toEqual(["root = Col([a]) // preview"]);
  });

  it("adds previews to the adapter's text events and passes the others on", async () => {
    const adapter: StreamProtocolAdapter = {
      async *parse() {
        yield { type: EventType.TEXT_MESSAGE_START, messageId: "m", role: "assistant" };
        for (const delta of ['a = Text("A")\n', "b", ' = Text("B")\nroot = Col([a, b])']) yield { type: EventType.TEXT_MESSAGE_CONTENT, messageId: "m", delta };
        yield { type: EventType.TEXT_MESSAGE_END, messageId: "m" };
      },
    };
    const events = [];
    for await (const event of withPreviews(adapter, library).parse(new Response())) events.push(event);
    expect(events.map((e) => e.type)).toEqual([EventType.TEXT_MESSAGE_START, EventType.TEXT_MESSAGE_CONTENT, EventType.TEXT_MESSAGE_CONTENT, EventType.TEXT_MESSAGE_END]);
    expect(events[2]).toMatchObject({ messageId: "m", delta: 'root = Col([a]) // preview\nb = Text("B")\nroot = Col([a, b]) // preview\nroot = Col([a, b])' });
  });
});
