import { createParser, type LibraryJSONSchema } from "@openuidev/lang-core";
import { describe, expect, it } from "vitest";
import spec from "@/generated/spec.json";
import { asProgram } from "./chat-answer";

describe("asProgram", () => {
  it("leaves programs alone, also unfinished ones", () => {
    for (const program of ['root = Text("Hi")', "$n = 1", "$n", "```openui-lang\nroot = Col([])", "// a plan\na = Text(\"A\")", "# note\n$n = 1", "Here it is:\n```\nroot = Col([])\n```", ""]) expect(asProgram(program)).toBe(program);
  });
  it("shows a Markdown answer as Markdown", () => {
    const parser = createParser(spec.schema as unknown as LibraryJSONSchema, spec.root);
    for (const text of ["Yes", "## Lisbon\n\nTake \"tram 28\" \\ walk.", "# Title\n\nSome text", "a == b is a test"]) {
      const { root, meta } = parser.parse(asProgram(text));
      expect(meta.errors).toEqual([]);
      expect(JSON.stringify(root)).toContain(JSON.stringify(text));
    }
  });
  it("only adds to it while it streams", () => {
    const text = "## Lisbon\n\nTake \"tram 28\"";
    for (let n = 3; n < text.length; n++) expect(asProgram(text.slice(0, n + 1), true).startsWith(asProgram(text.slice(0, n), true))).toBe(true);
  });
});
