import { library } from "../library";
import { documentFunctions } from "../shared-doc-functions";

export const tripLibrary = library.extend({ functions: { add: documentFunctions } });

// The CLI (npm run prompt) picks up these exports by name.
export { tripPromptOptions } from "./prompt-options";
