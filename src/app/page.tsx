"use client";
import "@/lib/devtools";
import "@openuidev/react-ui/styles/index.css";

import { AgentInterface, ToolLabelsProvider } from "@openuidev/react-ui";
import { chatInterface } from "@/lib/chat-interface";
import type { ActionEvent } from "@openuidev/react-lang";
import { ChartColumn, ChefHat, Dog, Drum, Hammer, MapPinned, Plane, UtensilsCrossed } from "lucide-react";
import { runLibraryAction } from "@/lib/actions";
import { withBase } from "@/lib/base-path";
import { localChatStorage, SaveMessages } from "@/lib/chat-storage";
import { webUrl } from "@/lib/components/style";
import { library } from "@/lib/library";
import { ThemeProvider } from "@openuidev/intelligent-ui-library";

// The chat opens @OpenUrl with a plain window.open of whatever URL the model wrote, and on
// openui.com this page shares its origin with the rest of the site. So only http(s) URLs open,
// in a new tab without an opener; a javascript: or data: URL does nothing.
if (typeof window !== "undefined") {
  const open = window.open.bind(window);
  window.open = (url?: string | URL) => {
    const safe = webUrl(String(url ?? ""));
    return safe ? open(safe, "_blank", "noopener,noreferrer") : null;
  };
}

// The examples OpenUI uses across its marketing: the homepage showcase (KALLAX, Kyoto),
// the README video (San Francisco) and the Intelligent UI blog posts (the rest).
const starters = [
  { displayText: "Build an IKEA KALLAX", prompt: "I just bought an IKEA KALLAX. Can you walk me through building it?", icon: <Hammer size={16} /> },
  { displayText: "Plan a day in San Francisco", prompt: "I'm in San Francisco for a day, plan a sightseeing route for me", icon: <MapPinned size={16} /> },
  { displayText: "Visit Kyoto in November", prompt: "Plan a slow four-day trip to Kyoto in November, with temples, gardens and a map", icon: <Plane size={16} /> },
  { displayText: "Plan a dinner menu", prompt: "Plan a dinner menu for friends, with a shopping list that scales with the number of guests", icon: <UtensilsCrossed size={16} /> },
  { displayText: "Cook a slow-roasted lamb", prompt: "Walk me through a slow-roasted lamb shoulder with potatoes and herbs", icon: <ChefHat size={16} /> },
  { displayText: "Design a dog vest", prompt: "Make a moodboard for a dog vest, with material options and colour choices", icon: <Dog size={16} /> },
  { displayText: "Build a sales dashboard", prompt: "Build an analytics dashboard over demo sales data, with a chart and a what-if scenario slider", icon: <ChartColumn size={16} /> },
  { displayText: "Jam in a drum lab", prompt: "Make a drum lab I can play: a 16-step sequencer with tempo, swing and a few performance pads", icon: <Drum size={16} /> },
];

// Shown among the reasoning, whose labels are Chinese too.
const toolLabels = {
  web_search: { running: "正在搜索网页", done: "已搜索网页", failed: "搜索失败" },
  read_page: { running: "正在阅读网页", done: "已阅读网页", failed: "网页读取失败" },
};

const chat = chatInterface("/api/chat", library);

// Threads and messages persist in localStorage (created once, on the client).
const storage = typeof window === "undefined" ? undefined : localChatStorage();

// The chat sends @ToAssistant and opens @OpenUrl itself; every other action,
// such as the library's @CopyToClipboard, reaches onAction.
function onAction(event: ActionEvent) {
  void runLibraryAction(event);
}

export default function Home() {
  // The library reads its mode from its own ThemeProvider, not from AgentInterface's theme.
  return (
    <ThemeProvider mode="light">
      <ToolLabelsProvider labels={toolLabels}>
        <div className="chat-shell">
          <AgentInterface
            {...chat}
            storage={storage}
            componentLibrary={library}
            onAction={onAction}
            agentName="OpenUI"
            logoUrl={withBase("/shiro-face.svg")}
            theme={{ mode: "light" }}
            starters={starters}
          >
            <AgentInterface.ThreadHeader showChatTitle={false} />
            <AgentInterface.Welcome
              image={<img src={withBase("/shiro-woodworker.svg")} alt="" className="welcome-mascot" />}
              title="What can I help with?"
              starterVariant="card"
              glowAnimation
            />
            <SaveMessages />
          </AgentInterface>
        </div>
      </ToolLabelsProvider>
    </ThemeProvider>
  );
}
