import { createParser, createStore, evaluateRoot, type EvalContext, type LibraryJSONSchema } from "@openuidev/lang-core";
import { library } from "@openuidev/intelligent-ui-library";
import type { ChatCompletionChunk } from "openai/resources/chat/completions";
import { describe, expect, it } from "vitest";
import { programs } from "@/app/gallery/programs";
import { toolPrograms } from "@/app/gallery/tool-programs";
import { createMinMaxFixer } from "./answer-fixes";
import { asResponsesEvents } from "./chat-handler";

function fix(source: string, size = source.length) {
  const fixer = createMinMaxFixer();
  let out = "";
  for (let i = 0; i < source.length; i += size) out += fixer.push(source.slice(i, i + size));
  return out + fixer.end();
}

const schema = library.toJSONSchema() as LibraryJSONSchema;
const parser = createParser(schema, "Col");
const functions = Object.fromEntries(
  Object.entries(library.functions ?? {}).map(([name, { fn }]) => [name, { ...schema.functions![name], fn }]),
) as EvalContext["ctx"]["functions"];
function value(expression: string) {
  const result = parser.parse(`$n = 3\nroot = Col([Text("" + ${expression})])`);
  const store = createStore();
  store.initialize(result.stateDeclarations, {});
  const root = evaluateRoot(result, { ctx: { getState: (name) => store.get(name), resolveRef: () => null, functions }, library, store, errors: [] });
  return (root?.props.children as { props: { text: string } }[])[0].props.text;
}

describe("@Max and @Min fixes", () => {
  it.each([
    ["@Max($n, 1)", "3"], ["@Min($n, 1)", "1"], ["@Max($n, 1, 8)", "8"], ["@Min([5, 9], 2)", "2"],
    ["@Max([5, 9], 12)", "12"], ["10 / @Max(@Min($n, 2), 1)", "5"], ["@Max(1, @Sum([3, 4]))", "7"],
    ["@Max(@Round($n / 2, 1), 1)", "1.5"], ["@Max ($n, @Count([1, 2, 3, 4]))", "4"],
  ])("%s is %s", (expression, expected) => {
    expect(value(expression)).not.toBe(expected);
    for (const size of [1, 2, 5, 100]) expect(value(fix(expression, size))).toBe(expected);
  });

  it("keeps a list with a smaller number after it right", () => {
    expect(value("@Max([5, 9], 1)")).toBe("9");
    expect(value(fix("@Max([5, 9], 1)"))).toBe("9");
  });

  it("leaves correct answers, text and comments alone", () => {
    const untouched = [
      "@Max([$a, 1])", "@Max($items.amount)", '@Sum(@Each($items, "i", i.qty * i.price))', "@Clamp($n, 1, 9)", "@Avg([2, 3, 4], 1)", "@Sum([2, 3, 4], 2)", "Max(1, 2)", "@MaxOf(1, 2)",
      'Text("@Max(1, 2) \\" @Max(3, 4)")', "// it's @Max(1, 2)\na = 1", "# @Max(1, 2)\na = 1", "a = @Max(1", "a = 4 / 2",
      ...programs.map((p) => p.code), ...toolPrograms.map((p) => p.code),
    ];
    for (const source of untouched) for (const size of [1, 7, source.length]) expect(fix(source, size)).toBe(source);
  });

  it("holds text back only while a call's first argument is open", () => {
    const fixer = createMinMaxFixer();
    expect(["a = @Max(", "$n", ", 1", ") + 2", "\nb = 1"].map((delta) => fixer.push(delta))).toEqual([
      "", "", "a = @Max(@Flatten([$n, 1", "])) + 2", "\nb = 1",
    ]);
  });

  it("corrects the stream and its final text, whatever the chunks", async () => {
    async function* chunks() {
      for (const content of ["a = @M", "ax($n", ",", " 1)\n", "b = @Min($x"]) yield { choices: [{ delta: { content } }] } as ChatCompletionChunk;
    }
    let streamed = "";
    let final = "";
    for await (const event of asResponsesEvents(chunks())) {
      if ("delta" in event) streamed += event.delta;
      if ("text" in event) final = event.text as string;
    }
    expect(streamed).toBe("a = @Max(@Flatten([$n, 1]))\nb = @Min($x");
    expect(final).toBe(streamed);
  });
});
