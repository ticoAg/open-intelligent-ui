"use client";
import "@/lib/devtools";
import "@openuidev/react-ui/styles/index.css";

import { clash } from "@/apps/clash";
import { Chat } from "@/lib/chat-app";

export default function Page() {
  return <Chat app={clash} />;
}
