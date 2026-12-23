import { BookOpen, Bot, Crown, Grid3x3, Puzzle, Swords, Target } from "lucide-react";
import { apiUrl } from "@/lib/base-path";
import { defineApp } from "@/lib/chat-app";
import { httpBackend } from "@/lib/chat-backend";
import { openAIResponses } from "@/lib/chat-format";
import { BoardPane } from "@/lib/chess/board-pane";
import { chessDocument } from "@/lib/chess/document";
import { chessLibrary } from "@/lib/chess/library";
import { siteMedia } from "@/lib/site-media";
import { site } from "./site";

export const chess = defineApp({
  ...site,
  id: "chess",
  name: "Chess Coach",
  welcome: "What shall we work on today?",
  library: chessLibrary,
  document: { ...chessDocument, name: "Board", icon: <Grid3x3 size="1em" />, view: BoardPane },
  backend: httpBackend({ url: apiUrl("/api/chess"), format: openAIResponses, media: siteMedia }),
  starters: [
    { displayText: "Learn the Italian", prompt: "Teach me the Italian Game as White, move by move", icon: <BookOpen size={16} /> },
    { displayText: "Play the engine", prompt: "Let me play a game as Black against the computer", icon: <Bot size={16} /> },
    { displayText: "Give me a puzzle", prompt: "Give me a mate-in-2 puzzle", icon: <Puzzle size={16} /> },
    { displayText: "Beat 1.e4 as Black", prompt: "What should I play as Black against 1.e4? I'm a beginner", icon: <Swords size={16} /> },
    { displayText: "Opening traps", prompt: "Show me a trap I can set in the Ruy Lopez", icon: <Target size={16} /> },
    { displayText: "Replay a classic", prompt: "Walk me through the Opera Game, Morphy vs the Duke and Count, 1858", icon: <Crown size={16} /> },
  ],
});
