import { library as base } from "@openuidev/intelligent-ui-library";
import { HtmlView } from "./html-view";
import { Markdown, Text } from "./live-text";
import { Mermaid } from "./mermaid";

/**
 * For library.extend: the components that draw while the model writes. The package's
 * vite plugin can cut the base library down, and extend() throws for one that is not there.
 */
export const liveComponents = { add: [Mermaid], override: [HtmlView, Markdown, Text].filter(({ name }) => name in base.components) };
