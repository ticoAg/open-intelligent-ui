import { pairToolActivity, type Message, type ToolActivity } from "@openuidev/react-ui";
import { withoutPreviews } from "./answer-preview";

// What the model did before it answered, in the order it did it: it thinks,
// calls tools, thinks about the results, and so on. The calls are in the saved
// messages; the reasoning is only on the page, kept next to the call it led to.

export type Reasoning = { before: ReadonlyMap<string, string>; current: string };
export type TraceStep = { type: "thought"; id: string; text: string; live: boolean } | { type: "tool"; id: string; activity: ToolActivity };

export const noReasoning: Reasoning = { before: new Map(), current: "" };

export function createReasoning() {
  let value = noReasoning;
  let frame = 0;
  const listeners = new Set<() => void>();
  function set(next: Reasoning) {
    value = next;
    // Tokens can arrive far faster than the screen refreshes; render once per frame.
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      for (const notify of listeners) notify();
    });
  }
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    read: () => value,
    reset: () => set(noReasoning),
    append: (text: string) => set({ ...value, current: value.current + text }),
    called(id: string) {
      if (value.current.trim()) set({ before: new Map(value.before).set(id, value.current), current: "" });
    },
  };
}

/** The steps of one turn. messages are those after its question, up to the next one. */
export function traceSteps(messages: Message[], { before, current }: Reasoning, running: boolean): TraceStep[] {
  const steps: TraceStep[] = [];
  const thought = (id: string, text: string, live = false) => {
    if (text.trim()) steps.push({ type: "thought", id, text: text.trim(), live });
  };
  const placed = new Set<string>();
  for (const message of messages) {
    if (message.role !== "assistant") continue;
    const activities = pairToolActivity(message, messages);
    if (!activities.length) continue;
    for (const [i, activity] of activities.entries()) {
      const { id } = activity.toolCall;
      thought(`before ${id}`, before.get(id) ?? "");
      placed.add(id);
      // What it wrote alongside its calls, rather than as the answer.
      if (i === 0) thought(`with ${id}`, withoutPreviews(message.content ?? ""));
      steps.push({ type: "tool", id: activity.id, activity });
    }
  }
  // A call's message can reach the page just after the call itself.
  for (const [id, text] of before) if (!placed.has(id)) thought(`before ${id}`, text);
  thought("current", current, running);
  return steps;
}

/** The text cut at its **bold** parts, which have the odd places. Marks that are still being written don't show. */
export const boldParts = (text: string): (string | undefined)[] => text.split(/\*\*(?=[^\s*])([^\n]*?[^\s*])(?:\*\*|\*?$)|\*{1,2}$/);
