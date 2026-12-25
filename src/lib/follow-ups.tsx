"use client";

import { defineComponent, useIsStreaming } from "@openuidev/react-lang";
import { createContext, use } from "react";
import { z } from "zod/v4";

/**
 * Asks the next question from within an answer. Null where it cannot be asked:
 * in an earlier answer, while one is on the way, when read-only, outside a chat.
 */
export const AskContext = createContext<((question: string) => void) | null>(null);

function Questions({ questions }: { questions: unknown }) {
  const ask = use(AskContext);
  const streaming = useIsStreaming();
  // The list arrives piece by piece, and the model may give more than it was asked to.
  const shown = (Array.isArray(questions) ? questions : []).filter((q): q is string => typeof q === "string" && !!q.trim()).slice(0, 3);
  if (!shown.length) return null;
  return (
    <div className="chat-followups">
      {shown.map((question, i) => (
        <button key={i} type="button" disabled={!ask || streaming} onClick={() => ask?.(question)}>
          {question}
        </button>
      ))}
    </div>
  );
}

/** Not in the default library; an app adds it: library.extend({ components: { add: [FollowUps] } }). */
export const FollowUps = defineComponent({
  name: "FollowUps",
  props: z.object({ questions: z.array(z.string()) }),
  description:
    "Up to three short questions the user may want to ask next, as buttons; a click sends one as the user's next message. Write them as the user would ask them, in the user's language. Put it last.",
  component: ({ props }) => <Questions questions={props.questions} />,
});
