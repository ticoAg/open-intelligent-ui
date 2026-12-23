import { z } from "zod/v4";
import { newGame, replay } from "./position";

const moves = z.array(z.string());

/** The game on the board beside the chat. */
export const chessDocument = {
  schema: z
    .object({
      moves: moves.describe("The moves played so far in SAN, from fen. [] for a new game."),
      mode: z
        .enum(["free", "computer", "line", "view"])
        .default("free")
        .describe("computer: the user plays side and the built-in engine answers. line: the user must play side's moves of line. free: the user moves both sides. view: nobody moves."),
      side: z.enum(["white", "black"]).default("white").describe("The user's side; the board is seen from it."),
      level: z.enum(["easy", "medium", "hard"]).default("medium").describe("The engine's strength in computer mode."),
      line: moves.default([]).describe("In line mode, the full line in SAN from fen, both sides' moves."),
      fen: z.string().nullable().default(null).describe("The start position; null for the normal one."),
    })
    .superRefine((doc, ctx) => {
      const refuse = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
      if (doc.fen !== null && newGame(doc.fen).fen().split(" ")[0] !== doc.fen.trim().split(" ")[0]) return refuse("fen", "not a valid position");
      for (const key of ["moves", "line"] as const) {
        const { bad, san } = replay(doc[key], doc.fen);
        if (bad) refuse(key, `${bad} is not legal after ${san.join(" ") || "the start position"}`);
      }
      if (doc.mode === "line" && !doc.line.length) refuse("line", "line mode needs the line");
    }),
  initial: { moves: [] as string[], mode: "free" as const, side: "white" as const, level: "medium" as const, line: [] as string[], fen: null },
};

export type ChessDocument = z.output<typeof chessDocument.schema>;
