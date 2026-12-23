"use client";
import "@/lib/devtools";
import "@openuidev/react-ui/styles/index.css";

import { chess } from "@/apps/chess";
import { Chat } from "@/lib/chat-app";

export default function Page() {
  return <Chat app={chess} />;
}
