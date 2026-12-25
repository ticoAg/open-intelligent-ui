import { library } from "@openuidev/intelligent-ui-library";
import { describe, expect, it } from "vitest";
import { actions } from "./actions";
import { FollowUps } from "./follow-ups";
import { pickComponents } from "./pick-components";

const base = library.extend({ actions: { add: actions } });
const options = { toolCalls: false, bindings: false, builtinFunctions: false };
const listed = (prompt: string) => Object.keys(base.components).filter((name) => new RegExp(`\\b${name}\\(`).test(prompt));

describe("a library of picked components", () => {
  it("puts only those in the prompt, with the root and without functions", () => {
    const picked = pickComponents(base, ["Card", "Title", "Text", "Table", "Divider"], { add: [FollowUps] });
    expect(Object.keys(picked.components).sort()).toEqual(["Card", "Col", "Divider", "FollowUps", "Table", "Text", "Title"]);
    expect(picked.functions ?? {}).toEqual({});
    const prompt = picked.prompt(options);
    expect(listed(prompt).sort()).toEqual(["Card", "Col", "Divider", "Table", "Text", "Title"]);
    expect(prompt).toContain("FollowUps(questions: string[])");
    for (const name of Object.keys(base.functions ?? {})) expect(prompt).not.toContain(`@${name}(`);
    expect(prompt).not.toContain("CopyToClipboard"); // nothing here takes an action
    expect(prompt.length).toBeLessThan(base.prompt(options).length / 2);
  });

  it("keeps the actions when a component takes one", () => {
    const prompt = pickComponents(base, ["Button"]).prompt(options);
    expect(prompt).toContain("CopyToClipboard");
    expect(prompt).not.toContain("Input(");
  });

  it("says which name it does not know, and what a component cannot do without", () => {
    expect(() => pickComponents(base, ["Text", "Tabel"])).toThrow("Not in the library: Tabel.");
    expect(() => pickComponents(base, ["Svg"])).toThrow(/Svg/);
  });
});
