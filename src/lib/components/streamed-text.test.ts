import { describe, expect, it } from "vitest";
import { closeMarks, holdLine, splitDiagrams } from "./streamed-text";

describe("closeMarks", () => {
  it.each([
    ["Start in **Alf", "Start in **Alf**"], ["Run `npm", "Run `npm`"], ["an *aside", "an *aside*"], ["see [the map](https://exa", "see the map"],
    ["Start in **", "Start in"], ["**Done** and plain", "**Done** and plain"], ["2 * 3 costs $5 (20~25)", "2 * 3 costs $5 (20~25)"], ["- > 25 people", "- > 25 people"], ["a <b", "a <b"],
  ])("%s", (text, closed) => expect(closeMarks(text).trimEnd()).toBe(closed));
});

describe("holdLine", () => {
  it("keeps the first line back until the separator comes", () => {
    for (const cut of ["Prices\n| a", "Prices\n| a | b |\n", "Prices\n| a | b |\n|", "Prices\n| a | b |\n| ", "Prices\n| a | b |\n|---|:"]) expect(holdLine(cut).trim()).toBe("Prices");
    for (const cut of ["Prices\n| a | b |\n|-", "Prices\n| a | b |\n|---|", "Prices\n| a | b |\n|---|---|\n| 1", "No table"]) expect(holdLine(cut)).toBe(cut);
  });
  it("keeps an opening fence back until its line is finished", () => {
    for (const cut of ["Hi\n`", "Hi\n```", "Hi\n```merm"]) expect(holdLine(cut)).toBe("Hi");
    expect(holdLine("Hi\n```js\nx")).toBe("Hi\n```js\nx");
    expect(holdLine("Run `npm")).toBe("Run `npm");
  });
});

describe("splitDiagrams", () => {
  it("cuts Markdown at its mermaid blocks, also an open one", () => {
    expect(splitDiagrams("Hi\n\n```mermaid\nflowchart TD\n  A --> B\n```\n\nBye\n```js\nx\n```")).toEqual([
      { kind: "text", text: "Hi\n\n" }, { kind: "mermaid", text: "flowchart TD\n  A --> B\n" }, { kind: "text", text: "\n\nBye\n```js\nx\n```" },
    ]);
    expect(splitDiagrams("```mermaid\npie\n  \"a\" : 1\n``")).toEqual([{ kind: "mermaid", text: "pie\n  \"a\" : 1\n``" }]);
    expect(splitDiagrams("Only text")).toEqual([{ kind: "text", text: "Only text" }]);
  });
});
