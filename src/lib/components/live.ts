import { HtmlView } from "./html-view";
import { Markdown, Text } from "./live-text";
import { Mermaid } from "./mermaid";

/** For library.extend: the components that draw while the model writes. */
export const liveComponents = { add: [Mermaid], override: [HtmlView, Markdown, Text] };
