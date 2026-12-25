import type { Message } from "@openuidev/react-ui";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { boldParts, createReasoning, noReasoning, traceSteps } from "./trace";

beforeEach(() => vi.stubGlobal("requestAnimationFrame", () => 1));

const calls = (id: string, content: string, ...callIds: string[]): Message[] => [
  { id, role: "assistant", content, toolCalls: callIds.map((callId) => ({ id: callId, type: "function", function: { name: "web_search", arguments: "{}" } })) },
  ...callIds.map((callId): Message => ({ id: `${callId}-result`, role: "tool", toolCallId: callId, content: "ok" })),
];
const show = (...args: Parameters<typeof traceSteps>) => traceSteps(...args).map((s) => (s.type === "tool" ? `[${s.id} ${s.activity.status}]` : `${s.text}${s.live ? "…" : ""}`));

describe("trace of a turn", () => {
  it("keeps reasoning and calls in the order they happened", () => {
    const store = createReasoning();
    store.append("first ");
    store.append("thought");
    store.called("a");
    store.called("b");
    store.append("second");
    store.called("c");
    store.append("third");
    const messages = [...calls("m1", "", "a", "b"), ...calls("m2", "let me read", "c")];
    const order = ["first thought", "[a complete]", "[b complete]", "second", "let me read", "[c complete]"];
    expect(show(messages, store.read(), true)).toEqual([...order, "third…"]);
    expect(show([...messages, { id: "m3", role: "assistant", content: "root = Col([])" }], store.read(), false)).toEqual([...order, "third"]);
  });

  it("keeps reasoning whose call has not reached the messages yet", () => {
    const store = createReasoning();
    store.append("why");
    store.called("a");
    expect(show([], store.read(), true)).toEqual(["why"]);
  });

  it("shows the saved calls without reasoning after a reload", () => {
    expect(show(calls("m1", "", "a"), noReasoning, false)).toEqual(["[a complete]"]);
    expect(show([{ id: "m", role: "assistant", content: "answer" }], noReasoning, false)).toEqual([]);
  });

  it("starts over when the question is sent again", () => {
    const store = createReasoning();
    store.append("old");
    store.called("a");
    store.reset();
    expect(show([], store.read(), true)).toEqual([]);
  });
});

it("cuts the reasoning at its bold parts, also while they are written", () => {
  expect(boldParts("**Plan.** Compare")).toEqual(["", "Plan.", " Compare"]);
  expect(boldParts("a **Pla")).toEqual(["a ", "Pla", ""]);
  expect(boldParts("a **Plan*")).toEqual(["a ", "Plan", ""]);
  expect(boldParts("a **").join("")).toBe("a ");
  expect(boldParts("2**3 and\n**kwargs, x")[0]).toBe("2**3 and\n");
  expect(boldParts("2 * 3 * 4")).toEqual(["2 * 3 * 4"]);
});
