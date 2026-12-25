import { describe, expect, it } from "vitest";
import { nextWrite } from "./html-frame";

describe("nextWrite", () => {
  const start = { text: "", done: false };
  it("sends only what is new, and the end of the page once", () => {
    expect(nextWrite(start, { text: "<p>a", done: false })).toEqual({ type: "iui-html-write", text: "<p>a", done: false });
    expect(nextWrite({ text: "<p>a", done: false }, { text: "<p>ab</p>", done: true })).toEqual({ type: "iui-html-write", text: "b</p>", done: true });
    expect(nextWrite({ text: "<p>a", done: false }, { text: "<p>a", done: true })).toMatchObject({ text: "", done: true });
    expect(nextWrite({ text: "<p>a", done: false }, { text: "<p>a", done: false })).toBeNull();
    expect(nextWrite({ text: "<p>a", done: true }, { text: "<p>a", done: true })).toBeNull();
  });
  it("starts over when the text changed instead of growing", () => {
    expect(nextWrite({ text: "<p>a", done: false }, { text: "<p>b", done: false })).toBe("restart");
    expect(nextWrite({ text: "<p>a", done: true }, { text: "<p>ab", done: true })).toBe("restart");
  });
});
