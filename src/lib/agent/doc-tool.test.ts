import { createParser, type LibraryJSONSchema } from "@openuidev/lang-core";
import { describe, expect, it } from "vitest";
import tripSpec from "@/generated/trip-spec.json";
import { chessDocument } from "../chess/document";
import { openingGame, puzzleGame, sparringGame } from "../chess/prompt-options";
import { docParameters } from "../doc-parameters";
import { readSaved, type DocContent } from "../shared-doc";
import { moveStop, removeStop, tripDocument, type TripDocument } from "../trip/document";
import { exampleAnswer } from "../trip/prompt-options";
import { createDocTool, docIn, withDoc } from "./doc-tool";

const signal = new AbortController().signal;
const apps: [string, DocContent][] = [["chess", chessDocument], ["trip", tripDocument]];

describe("save_doc", () => {
  // `npm run generate` writes these files, for backends that are not this one.
  it.each(apps)("%s: its arguments are the generated JSON Schema", async (id, content) => {
    await expect(`${JSON.stringify(docParameters(content), null, 2)}\n`).toMatchFileSnapshot(`../../generated/${id}-doc.schema.json`);
  });

  it.each(apps)("%s: the initial document is valid", (_, { schema, initial }) => {
    expect(schema.parse(initial)).toEqual(initial);
  });

  it("returns each version for the page and a short answer for the model", async () => {
    const tool = createDocTool(chessDocument, { rev: 4, data: chessDocument.initial });
    const first = await tool.run({ moves: ["e4"], mode: "computer" }, signal);
    expect(first.content).not.toContain("e4");
    expect(readSaved(first.display!)).toEqual({ rev: 5, data: { ...chessDocument.initial, moves: ["e4"], mode: "computer" } });
    expect(readSaved((await tool.run({ moves: [] }, signal)).display!)!.rev).toBe(6);
  });

  it("tells the model what is wrong, and does not count that as a version", async () => {
    const tool = createDocTool(chessDocument, { rev: 0, data: chessDocument.initial });
    await expect(tool.run({ moves: ["e4", "e5", "Ke3"] }, signal)).rejects.toThrow("moves: Ke3 is not legal after e4 e5");
    await expect(tool.run({ moves: [], fen: "nonsense" }, signal)).rejects.toThrow("fen: not a valid position");
    await expect(tool.run({ moves: [], mode: "line" }, signal)).rejects.toThrow("line");
    await expect(tool.run({}, signal)).rejects.toThrow("moves");
    expect(readSaved((await tool.run({ moves: [] }, signal)).display!)!.rev).toBe(1);
  });

  it("starts from the document the request brought, if it is one", () => {
    expect(docIn({ rev: 3, data: { ...chessDocument.initial, moves: ["d4"] } }, chessDocument)).toMatchObject({ rev: 3, data: { moves: ["d4"] } });
    for (const sent of [undefined, null, "x", { rev: 3 }, { rev: 3, data: { moves: "e4" } }]) expect(docIn(sent, chessDocument)).toEqual({ rev: 0, data: chessDocument.initial });
    expect(withDoc("Hi", { rev: 1, data: { a: 1 } })).toMatch(/{"a":1}[\s\S]*Hi$/);
  });
});

describe("the prompts' examples", () => {
  it.each([openingGame, sparringGame, puzzleGame])("chess document %# is valid", (game) => {
    expect(chessDocument.schema.safeParse(game).success).toBe(true);
  });

  it("the trip answer parses without errors", () => {
    const { root, meta } = createParser(tripSpec.schema as unknown as LibraryJSONSchema).parse(exampleAnswer);
    expect(root).not.toBeNull();
    expect(meta.errors).toEqual([]);
    expect(meta.unresolved).toEqual([]);
  });
});

describe("editing a trip", () => {
  const trip = (...days: string[]): TripDocument => ({ title: "", days: days.map((stops, i) => ({ title: `${i}`, stops: [...stops].map((name) => ({ name })) })) });
  const stops = (t: TripDocument) => t.days.map((d) => d.stops.map((s) => s.name).join(""));

  it("moves a stop within its day and into the next one", () => {
    const start = trip("abc", "de");
    expect(stops(moveStop(start, 0, 0, 1))).toEqual(["bac", "de"]);
    expect(stops(moveStop(start, 0, 2, 1))).toEqual(["ab", "cde"]);
    expect(stops(moveStop(start, 1, 0, -1))).toEqual(["abcd", "e"]);
    expect(moveStop(start, 0, 0, -1)).toBe(start);
    expect(moveStop(start, 1, 1, 1)).toBe(start);
    expect(stops(removeStop(start, 0, 1))).toEqual(["ac", "de"]);
    expect(stops(start)).toEqual(["abc", "de"]);
  });

  it("keeps a day's times in order", () => {
    const start: TripDocument = { title: "", days: [{ title: "", stops: [{ name: "a", time: "09:00" }, { name: "b", time: "11:00" }] }, { title: "", stops: [] }] };
    expect(moveStop(start, 0, 0, 1).days[0].stops).toEqual([{ name: "b", time: "09:00" }, { name: "a", time: "11:00" }]);
    expect(moveStop(start, 0, 1, 1).days[1].stops).toEqual([{ name: "b" }]);
  });
});
