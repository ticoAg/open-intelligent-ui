import { useEffect } from "react";
import { defaultTexts, type ChatTexts } from "./chat-texts";

// OpenUI's components write their words in English and take no others, so the
// app's words are put over them on the page. Each rule is tied to the class of
// the control that has the word: nothing a person or the model wrote changes.

type Rule = [selector: string, words: [english: string, key: keyof ChatTexts][]];

const each = (selector: string) => `${selector}, ${selector} *`;
const composer = ".openui-agent-thread-composer__submit-button, .openui-agent-desktop-welcome-composer__submit-button";
const sidebar = [["Open sidebar", "openSidebar"], ["Expand sidebar", "openSidebar"], ["Close sidebar", "closeSidebar"], ["Collapse sidebar", "closeSidebar"]] as Rule[1];

const rules: Rule[] = [
  [composer, [["Send message", "send"], ["Send", "send"], ["Cancel message", "stop"], ["Cancel", "stop"]]],
  [".openui-agent-new-chat-button, .openui-agent-new-chat-floating-button, .openui-agent-mobile-header-new-chat", [["New chat", "newChat"]]],
  [each(".openui-agent-sidebar-tooltip"), [["New Chat", "newChat"], ["History", "history"], ...sidebar]],
  [each(".openui-agent-tooltip"), [...sidebar]],
  [".openui-agent-sidebar-header__toggle-button, .openui-agent-mobile-header > button", sidebar],
  [".openui-agent-thread-scroll-latest", [["Scroll to latest message", "scrollToLatest"]]],
  [each(".openui-agent-thread-error"), [["Something went wrong", "error"], ["An unexpected error occurred. Please try again.", "errorUnexplained"], ["Could not sign in.", "signInFailed"]]],
  [".openui-agent-ambient-loader__label", [["Loading conversation…", "loadingChat"]]],
  [".openui-agent-thread-list-skeleton", [["Loading threads", "loadingThreads"]]],
  [".openui-agent-history-button", [["Chat history", "history"]]],
  [each(".openui-agent-history-menu"), [["Recent chats", "recentChats"], ["No chats yet", "noChats"]]],
  [".openui-agent-thread-header__actions-trigger, .openui-agent-thread-button-dropdown-trigger", [["Chat actions", "chatActions"], ["Thread actions", "chatActions"]]],
  [each(".openui-agent-thread-button-dropdown-menu-item"), [["Rename", "rename"], ["Delete", "deleteChat"]]],
  [each(".openui-agent-thread-header__actions-item"), [["Rename", "rename"], ["Delete", "deleteChat"]]],
  [each(".openui-agent-rename-dialog"), [["Rename chat", "renameChat"], ["Chat title", "chatTitle"], ["Save", "save"], ["Cancel", "cancel"]]],
  [".openui-genui-user-message__form-state-header, .openui-genui-user-message__form-state-label", [["Form data (", "formData"]]],
  [".openui-code-block-copy-button", [["Copy code", "copyCode"], ["Copied to clipboard", "copied"], ["Copied!", "copied"]]],
  [each(".openui-intelligent-code-copy"), [["Copy code", "copyCode"], ["Copy", "copy"], ["Copied", "copied"]]],
  [".openui-intelligent-carousel button", [["Previous", "previous"], ["Next", "next"]]],
  [".openui-intelligent-timer", [["Timer", "timer"]]],
  [each(".openui-intelligent-timer-actions"), [["Start", "start"], ["Pause", "pause"], ["Resume", "resume"], ["Reset", "reset"]]],
  [".openui-intelligent-popover-trigger", [["Show details", "showDetails"]]],
  [".openui-intelligent-html-view-wait", [["Preparing the interactive view…", "preparingView"]]],
];

const ATTRIBUTES = ["aria-label", "title", "placeholder"];

/** Replaces OpenUI's words under root with the app's, as they appear. Returns how to stop. */
export function translateUpstream(texts: ChatTexts, root: HTMLElement): (() => void) | undefined {
  const changed = rules.flatMap(([selector, words]) => {
    const to = new Map(
      words
        .filter(([, key]) => texts[key] !== defaultTexts[key])
        // "Form data (" is followed by the number of fields.
        .map(([english, key]) => [english, english.endsWith(" (") ? `${texts[key]} (` : texts[key]]),
    );
    return to.size ? [{ selector, to, done: new Set(to.values()) }] : [];
  });
  if (!changed.length) return; // nothing to replace: OpenUI's words are the app's
  // A word that is already one of the app's stays, so that no two rules take turns.
  const word = ({ to, done }: (typeof changed)[number], text: string | null) => (text === null || done.has(text) ? undefined : to.get(text));
  function translate() {
    for (const rule of changed) {
      for (const element of root.querySelectorAll(rule.selector)) {
        for (const name of ATTRIBUTES) {
          const next = word(rule, element.getAttribute(name));
          if (next !== undefined) element.setAttribute(name, next);
        }
        for (const node of element.childNodes) {
          const next = node.nodeType === Node.TEXT_NODE ? word(rule, node.nodeValue) : undefined;
          if (next !== undefined) node.nodeValue = next;
        }
      }
    }
  }
  const observer = new MutationObserver(translate);
  observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES });
  translate();
  return () => observer.disconnect();
}

/** Menus, dialogs and tooltips open outside the chat's own element, so the whole body is watched. */
export function useUpstreamTexts(texts: ChatTexts) {
  useEffect(() => translateUpstream(texts, document.body), [texts]);
}
