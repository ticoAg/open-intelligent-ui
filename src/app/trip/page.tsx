"use client";
import "@/lib/devtools";
import "@openuidev/react-ui/styles/index.css";

import { trip } from "@/apps/trip";
import { Chat } from "@/lib/chat-app";

export default function Page() {
  return <Chat app={trip} />;
}
