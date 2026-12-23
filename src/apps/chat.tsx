import { ChartColumn, ChefHat, Dog, Drum, Hammer, MapPinned, Plane, UtensilsCrossed } from "lucide-react";
import { apiUrl } from "@/lib/base-path";
import { defineApp } from "@/lib/chat-app";
import { httpBackend } from "@/lib/chat-backend";
import { openAIResponses } from "@/lib/chat-format";
import { library } from "@/lib/library";
import { siteMedia } from "@/lib/site-media";
import { site } from "./site";

export const chat = defineApp({
  ...site,
  id: "oiu",
  name: "OpenUI",
  welcome: "What can I help with?",
  library,
  backend: httpBackend({ url: apiUrl("/api/chat"), format: openAIResponses, media: siteMedia }),
  // The examples OpenUI uses across its marketing: the homepage showcase (KALLAX, Kyoto),
  // the README video (San Francisco) and the Intelligent UI blog posts (the rest).
  starters: [
    { displayText: "Build an IKEA KALLAX", prompt: "I just bought an IKEA KALLAX. Can you walk me through building it?", icon: <Hammer size={16} /> },
    { displayText: "Plan a day in San Francisco", prompt: "I'm in San Francisco for a day, plan a sightseeing route for me", icon: <MapPinned size={16} /> },
    { displayText: "Visit Kyoto in November", prompt: "Plan a slow four-day trip to Kyoto in November, with temples, gardens and a map", icon: <Plane size={16} /> },
    { displayText: "Plan a dinner menu", prompt: "Plan a dinner menu for friends, with a shopping list that scales with the number of guests", icon: <UtensilsCrossed size={16} /> },
    { displayText: "Cook a slow-roasted lamb", prompt: "Walk me through a slow-roasted lamb shoulder with potatoes and herbs", icon: <ChefHat size={16} /> },
    { displayText: "Design a dog vest", prompt: "Make a moodboard for a dog vest, with material options and colour choices", icon: <Dog size={16} /> },
    { displayText: "Build a sales dashboard", prompt: "Build an analytics dashboard over demo sales data, with a chart and a what-if scenario slider", icon: <ChartColumn size={16} /> },
    { displayText: "Jam in a drum lab", prompt: "Make a drum lab I can play: a 16-step sequencer with tempo, swing and a few performance pads", icon: <Drum size={16} /> },
  ],
  // Shown among the reasoning, whose labels are Chinese too.
  toolLabels: {
    web_search: { running: "正在搜索网页", done: "已搜索网页", failed: "搜索失败" },
    read_page: { running: "正在阅读网页", done: "已阅读网页", failed: "网页读取失败" },
  },
});
