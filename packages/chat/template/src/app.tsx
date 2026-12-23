import { defineApp, httpBackend, openAIResponses } from "@ticoag/open-intelligent-ui";
import { library } from "./library";

export const app = defineApp({
  id: "support", // names this app's saved chats in the browser
  name: "Support",
  welcome: "How can we help?",
  library,
  backend: httpBackend({ url: "/api/chat", format: openAIResponses }),
  starters: [
    { displayText: "Where is my order?", prompt: "Where is my order 1042?" },
    { displayText: "Compare two plans", prompt: "Compare the Basic and Pro plans side by side" },
  ],
});
