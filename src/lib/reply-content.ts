import { buildMessage } from "@openuidev/lang-core";

export type Sender = { name: string; /** http(s) URL */ avatar?: string };
export type IncomingMessage = {
  /** The same id as in the thread's history, so that it shows once. */
  id: string;
  content: string;
  /** text is Markdown and the default; openui is OpenUI Lang. */
  format?: "text" | "openui";
  sender: Sender;
};

/** The content of a reply as backends store and send it, with its sender. */
export const replyContent = ({ content, format = "text", sender }: Omit<IncomingMessage, "id">) =>
  buildMessage({ content, attributes: { sender: sender.name, ...(sender.avatar ? { avatar: sender.avatar } : {}), format } });
