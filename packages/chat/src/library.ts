import { library as baseLibrary } from "@openuidev/intelligent-ui-library";
import { actions } from "../../../src/lib/actions";
import { liveComponents } from "../../../src/lib/components/live";

/** Components, @functions and actions for general answers. library.extend() adds an app's own. */
export const library = baseLibrary.extend({ components: liveComponents, actions: { add: actions } });

export { promptOptions } from "@openuidev/intelligent-ui-library";
export { defineAction, defineComponent, defineFunction } from "@openuidev/react-lang";
export { useChatFetch, useThreadId } from "../../../src/lib/chat-context";
export { FollowUps } from "../../../src/lib/follow-ups";
export { pickComponents } from "../../../src/lib/pick-components";
export { documentFunctions } from "../../../src/lib/shared-doc-functions";
