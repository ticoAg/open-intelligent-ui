"use client";

import type { DocViewProps } from "../chat-doc";
import { Board, Moves } from "./components";
import type { ChessDocument } from "./document";

const LEVELS = ["easy", "medium", "hard"] as const;

export function BoardPane({ data, change, readOnly }: DocViewProps<ChessDocument>) {
  const fen = data.fen ?? undefined;
  return (
    <div className="ch-pane">
      <Board
        moves={data.moves}
        onMoves={(moves, options) => change({ ...data, moves }, options)}
        fen={fen}
        mode={readOnly ? "view" : data.mode}
        side={data.side}
        level={data.level}
        line={data.line}
        arrows={[]}
        highlights={[]}
        canUndo={false}
      />
      {data.mode === "computer" && !readOnly && (
        <div className="ch-levels" role="radiogroup" aria-label="Engine strength">
          {LEVELS.map((level) => (
            <button key={level} type="button" role="radio" aria-checked={level === data.level} onClick={() => change({ ...data, level })}>
              {level}
            </button>
          ))}
        </div>
      )}
      <Moves moves={data.moves} fen={fen} />
    </div>
  );
}
