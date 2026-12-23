/** For the prompt of an app with a document. what names it in a few words, e.g. "the itinerary". */
export const documentRules = (what: string) => [
  `Beside the chat, the user sees and edits one shared document: ${what}. Each user message starts with its current content, which may have changed since your last answer because the user edits it too.`,
  "To change the document, call the tool save_doc before you write the answer. Its arguments are the complete new document: it replaces the old one, so keep everything the user did not ask to change. Never say it changed without that call, and do not call it when the user only asks a question.",
  "The page draws the document itself, so do not repeat it in the answer. Keep the answer short: what you did or found, and what the user can do next.",
  "In an answer the document is $doc. It is already there and always current: read it like any $variable and never declare it (no line starting with $doc =). A button can change it at once without a message to you: @Set($doc, @With($doc, {field: value})) changes only the fields given.",
];
