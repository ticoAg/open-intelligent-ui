import { withBase } from "@/lib/base-path";
import { chineseTexts } from "@/lib/chat-texts";

const { thinking, thought, updating, updated, updateFailed } = chineseTexts;

/** What every chat on this site shares. */
export const site = {
  logoUrl: withBase("/shiro-face.svg"),
  image: <img src={withBase("/shiro-woodworker.svg")} alt="" className="welcome-mascot" />,
  texts: { thinking, thought, updating, updated, updateFailed },
  embedOrigins: (process.env.NEXT_PUBLIC_EMBED_ORIGINS ?? "").split(",").filter(Boolean),
};
