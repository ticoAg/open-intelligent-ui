import { Castle, Coins, Crown, Shield, Swords, Zap } from "lucide-react";
import { apiUrl } from "@/lib/base-path";
import { defineApp } from "@/lib/chat-app";
import { httpBackend } from "@/lib/chat-backend";
import { openAIResponses } from "@/lib/chat-format";
import { coachLibrary } from "@/lib/coach/library";
import { siteMedia } from "@/lib/site-media";
import { site } from "./site";

export const clash = defineApp({
  ...site,
  id: "coach",
  name: "Deck Coach",
  welcome: "Which deck are we fixing?",
  library: coachLibrary,
  backend: httpBackend({ url: apiUrl("/api/clash"), format: openAIResponses, media: siteMedia }),
  starters: [
    { displayText: "Counter Hog Rider", prompt: "Build me a deck that counters Hog Rider", icon: <Shield size={16} /> },
    { displayText: "Fix my deck", prompt: "Rate my deck and suggest swaps: Golem, Night Witch, Baby Dragon, Lumberjack, Tornado, Lightning, Barbarian Barrel, Mega Minion", icon: <Swords size={16} /> },
    { displayText: "Mega Knight vs P.E.K.K.A", prompt: "Mega Knight vs P.E.K.K.A: which should I use?", icon: <Crown size={16} /> },
    { displayText: "Why did I lose?", prompt: "I keep losing to Lava Hound and Balloon with my Hog cycle deck. What am I doing wrong?", icon: <Zap size={16} /> },
    { displayText: "Cheap cycle deck", prompt: "Make me a fast cycle deck under 3.0 average elixir", icon: <Coins size={16} /> },
    { displayText: "Beat buildings", prompt: "Build a deck that beats X-Bow and Mortar", icon: <Castle size={16} /> },
  ],
  notice: <p className="coach-disclaimer">Fan-made demo. Not affiliated with or endorsed by Supercell.</p>,
});
