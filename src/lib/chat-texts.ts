import { createContext } from "react";

/** The chat's own words. An app sets the ones it wants different as `texts`. */
export const defaultTexts = {
  newChat: "New Chat",
  threads: "Threads",
  placeholder: "Ask anything...",
  thinking: "Thinking…",
  thought: "Reasoning",
  toolRunning: "In progress",
  toolDone: "Done",
  toolFailed: "Failed",
  updating: "Updating",
  updated: "Updated",
  updateFailed: "Update failed",
  closeChat: "Close chat",
  backToChat: "Back to the chat",
  undo: "Undo",
  redo: "Redo",
  replaced: "A newer version replaced yours. Undo brings yours back.",
  unsaved: "Your last change is not saved.",
  tryAgain: "Try again",
  joined: "{name} has joined",
};

export type ChatTexts = typeof defaultTexts;

export const chineseTexts: ChatTexts = {
  newChat: "新聊天",
  threads: "历史聊天",
  placeholder: "想问什么…",
  thinking: "正在思考…",
  thought: "思考过程",
  toolRunning: "进行中",
  toolDone: "完成",
  toolFailed: "失败",
  updating: "正在更新",
  updated: "已更新",
  updateFailed: "更新失败",
  closeChat: "关闭聊天",
  backToChat: "返回聊天",
  undo: "撤销",
  redo: "重做",
  replaced: "已换成较新的版本，撤销可以恢复你的改动。",
  unsaved: "最后一次改动还没有保存。",
  tryAgain: "重试",
  joined: "{name} 已接入",
};

export const TextsContext = createContext(defaultTexts);
