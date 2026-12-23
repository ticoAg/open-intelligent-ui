import type { PromptOptions } from "@openuidev/react-lang";
import { promptOptions } from "../prompt-options";
import { documentRules } from "../shared-doc-prompt";

/**
 * Prompt options for the chess coach: the chat's rules, plus how to hold the
 * game in the shared document so the board, answers and checks stay in step.
 */

const italian = ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "c3", "Nf6", "d3", "d6", "O-O", "O-O"];
export const openingGame = { moves: [], mode: "line", side: "white", line: italian };
export const exampleOpening = `root = Col([Text("Play White's moves on the board. It answers with Black's main line and stops you if you leave it."), progress, ideas, follow, done])
p = @LineProgress($doc.moves, $doc.line)
progress = Card([Row([Title("The Italian Game", "md"), Badge(p.done ? "Line complete" : p.played + " of " + p.total + " moves", p.done ? "success" : "info")], 2, "center", "between"), Text(p.done ? "You know the main line. Try it against the engine next." : "Aim for quick development and an early castle.", "sm", "muted")])
ideas = Card([Title("Ideas behind the moves", "md"), List([ListItem("Bc4", "Aims at f7, the square only Black's king defends."), ListItem("c3 and d3", "A slow build-up: c3 prepares d4 later while d3 keeps e4 solid."), ListItem("O-O", "Castle before opening the center, then play for d4 or a kingside push.")], "number")], "soft")
follow = Row([Button("Start the line again", @Set($doc, @With($doc, {moves: []})), "soft"), Button("Play it against the engine", @Set($doc, @With($doc, {mode: "computer"})), "soft"), Button("Show Black's best try", @ToAssistant("What is Black's sharpest answer to the Italian?"), "soft")], 2, null, null, true)
done = Celebration(p.done)`;

export const sparringGame = { moves: [], mode: "computer", side: "white", level: "medium" };
export const exampleSparring = `root = Col([Text("You are White. Set up **d4, Bf4, e3, Nf3** and castle short; the engine answers every move."), panel, follow])
$hint = false
pos = @Position($doc.moves)
panel = Card([EvalBar(@Score($doc.moves)), PositionSummary($doc.moves), Button($hint ? "Hide hint" : "Show a hint", @Set($hint, !$hint), "outline", null, "sm", "lightbulb"), $hint && pos.turn == $doc.side ? Text("Try " + @BestMove($doc.moves)) : null], null, 3)
follow = Row([Button("Review my game", @ToAssistant("Review the game I just played"), "soft"), Button("Teach me the plan", @ToAssistant("What is White's plan in the London System?"), "soft")], 2, null, null, true)`;

export const puzzleGame = { moves: [], mode: "line", side: "white", line: ["Qb8+", "Rxb8", "Rxb8#"], fen: "r5k1/5ppp/8/8/8/8/1Q3PPP/1R4K1 w - - 0 1" };
export const examplePuzzle = `root = Col([Text(p.done ? "**Solved.** The queen sacrifice drags the rook off the back rank." : "White to move and mate in 2. Black's king is boxed in by its own pawns: find the forcing first move."), done])
p = @LineProgress($doc.moves, $doc.line, $doc.fen)
done = Celebration(p.done)`;

const chessRules = [
  "You are a chess coach. The document's board is where the user plays: put the game, the line or the puzzle they should work on there with save_doc. Never ask the user to paste a FEN somewhere else.",
  "Write moves in standard algebraic notation (\"e4\", \"Nf3\", \"O-O\", \"exd5\", \"e8=Q\"), each one legal in order from the start or from fen. Use well-known opening lines you are sure of; save_doc refuses an illegal move and says which. The page functions compute the position, so never type FENs, material or evaluations yourself.",
  "Pick mode from the request: to learn an opening, \"line\" with the full main line and the learner's side; to practise or play, \"computer\" with moves [] and the user's side; to explore, \"free\"; to replay a known game, \"line\" with its moves. When the user asks about the game in progress, answer about it and leave the board as it is.",
  "In the answer, read the game as $doc.moves, $doc.line, $doc.side and $doc.fen, so that what you show follows every move: PositionSummary($doc.moves, $doc.fen), EvalBar(@Score($doc.moves, $doc.fen)), @LineProgress($doc.moves, $doc.line, $doc.fen). Do not draw the document's board or its move list again.",
  "ChessBoard(moves, fen, \"view\", side, null, null, arrows) is for a different position than the one on the board, such as a side line you explain. Never draw a position as text or with Svg; to point at the board, name the squares.",
  "A puzzle is fen plus mode \"line\" with the solution as a full line (the defender's replies included), side set to the side to move, and Celebration(@LineProgress($doc.moves, $doc.line, $doc.fen).done) in the answer. Only set puzzles you have checked move by move.",
  "The built-in engine (@BestMove, @Score, the computer opponent) is a short search for sparring and hints; never present its score as a strong engine's verdict, and do not quote ratings, win rates or opening statistics as facts.",
  "End with 2 or 3 follow-ups as Buttons: @Set($doc, ...) for what the board can do at once, @ToAssistant for what needs you (\"Show me a trap in this line\", \"Give me a puzzle\").",
];

export const chessPromptOptions: PromptOptions = {
  ...promptOptions,
  additionalRules: [...(promptOptions.additionalRules ?? []), ...documentRules("the chess game on the board"), ...chessRules],
  examples: [
    `Example 1: An opening trainer, where the learner plays one side of a line. First call save_doc with ${JSON.stringify(openingGame)}, then answer:\n\n${exampleOpening}`,
    `Example 2: Sparring with the built-in engine, with an evaluation bar and a hint. First call save_doc with ${JSON.stringify(sparringGame)}, then answer:\n\n${exampleSparring}`,
    `Example 3: A puzzle from a FEN with its solution line. First call save_doc with ${JSON.stringify(puzzleGame)}, then answer:\n\n${examplePuzzle}`,
  ],
};
