import { library as intelligentUiLibrary } from "@openuidev/intelligent-ui-library";
import { actions } from "./actions";
import "./components/theme.css";
import "./components/components.css";
import "./components/live.css";
import "./components/map/map.css";
import { HtmlView } from "./components/html-view";
import { MapMarker, MapView } from "./components/map/map";
import { Mermaid } from "./components/mermaid";
import { SearchImage } from "./components/search-image";

/**
 * @openuidev/intelligent-ui-library (the components and @functions a model
 * composes) plus what only this app can do: photos it finds for a query, a
 * street map, copying to the clipboard, Mermaid diagrams, and an HtmlView that
 * shows its page while the model writes it.
 */
export const library = intelligentUiLibrary.extend({
  components: { add: [SearchImage, MapView, MapMarker, Mermaid], override: [HtmlView] },
  actions: { add: actions },
});

// The CLI (npm run prompt) picks up these exports by name.
export { dashboardPromptOptions, promptOptions } from "./prompt-options";
