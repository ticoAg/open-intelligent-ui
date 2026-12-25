import { library as baseLibrary } from "@openuidev/intelligent-ui-library";
import { actions } from "../../../src/lib/actions";
import { HtmlView } from "../../../src/lib/components/html-view";
import { Mermaid } from "../../../src/lib/components/mermaid";

/** Components, @functions and actions for general answers. library.extend() adds an app's own. */
export const library = baseLibrary.extend({ components: { add: [Mermaid], override: [HtmlView] }, actions: { add: actions } });

export { promptOptions } from "@openuidev/intelligent-ui-library";
export { defineAction, defineComponent, defineFunction } from "@openuidev/react-lang";
export { documentFunctions } from "../../../src/lib/shared-doc-functions";
