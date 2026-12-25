# Open Intelligent UI

A chat whose answers are interactive interfaces instead of text: forms, charts, tables, drawings and your own components. The model arranges them in [OpenUI Lang](https://www.openui.com); this package draws them.

One chat runs as a widget on any website, inside a page, as a page of its own on a computer or a phone, and in the WebView of an app. It is the front end only: answers come from [your backend](docs/backend.md), in any language and with any model.

## Start

You need Node 22 or later and a model behind OpenAI's Chat Completions API, which most services offer.

```bash
npx @ticoag/open-intelligent-ui create my-chat
cd my-chat
npm install
cp .env.example .env    # then fill in your model
npm run server          # and, in another terminal:
npm run dev
```

| File | What it holds |
|---|---|
| `src/app.tsx` | The app: its name, first questions, components and backend |
| `src/library.tsx` | Your components and what the model should know. Run `npm run prompt` after a change |
| `server/server.mjs` | The smallest backend, about 100 lines. Replace it with [your own](docs/backend.md) |

`npm run build` writes the page and `loader.js` to `dist/`, for any web server. `npm start` serves them together with the example backend.

**With your own backend,** give `httpBackend` its address and delete `server/`, the scripts `server` and `start`, the dependency `openai` and the proxy in `vite.config.ts`. Point `--out` in the script `prompt` to where your backend reads the prompt. The `.spec.json` beside it is only for OpenUI's own service.

To add the chat to an existing React 19 project, install `@ticoag/open-intelligent-ui` and `zod` and copy those files. `<Chat app={app} />` fills the element around it, which needs a height. With Vite, use the plugin in the template's `vite.config.ts`. With Next.js, put `<Chat>` and `defineApp` in a file that starts with `"use client"`.

## The app

```tsx
import { chineseTexts, defineApp, httpBackend, openAIResponses } from "@ticoag/open-intelligent-ui";

export const app = defineApp({
  id: "support",                // names its saved chats in the browser; changing it hides them
  name: "Support",
  welcome: "How can we help?",
  library,
  backend: httpBackend({ url: "https://api.example.com/chat", format: openAIResponses }),
  starters: [{ displayText: "Where is my order?", prompt: "Where is my order?" }],

  // All optional:
  logoUrl: "/logo.svg",
  image: <img src="/mascot.svg" alt="" />,            // above the welcome question
  texts: chineseTexts,                                // or only the words you want different
  localize: (locale) => (locale.startsWith("zh") ? { texts: chineseTexts, welcome: "需要什么帮助？" } : {}),
  toolLabels: { find_order: { running: "Looking up the order", done: "Looked up the order", failed: "Could not look it up" } },
  toolDetails: false,                                 // true: calls open to their arguments and results
  threadList: true,                                   // false: one conversation at a time, no list of them
  deleteThreads: true,                                // false: for a backend that cannot delete one
  embedOrigins: ["https://www.example.com"],          // sites that may embed the chat
  notice: <p>Answers can be wrong.</p>,               // under the chat
});
```

`httpBackend` also takes:

| | |
|---|---|
| `storage`, `docs`, `events` | Conversations, documents and replies from people on [your server](docs/backend.md) |
| `fetch` | How requests are sent: `hostFetch`, the default, with the token of the page around the chat, or [`sessionFetch`](#on-a-phone-and-in-an-app) |
| `headers` | More headers for every request |
| `media` | [Photos and routes](#photos-and-maps) |

### Words and languages

`texts` replaces any of the chat's words; `defaultTexts` lists them all, and `chineseTexts` is a complete set. For a chat in several languages, the page around it names the reader's with `mount({ locale })`, or a link with `?locale=`, and `localize` gives the words for it: `texts`, and also `name`, `welcome`, `starters`, `toolLabels` and `notice`. What it leaves out stays as `defineApp` has it.

OpenUI takes few of its words from outside, so for the rest (send and stop, menus, dialogs, screen reader labels, the copy, timer and carousel buttons of answers) the chat replaces them on the page. These stay in English: form validation messages, the placeholders of date pickers and the labels of the map in `/media`.

### Colours

`theme` in `defineApp` changes the chat's colours and other values of OpenUI's theme, in the frame and in the answers. The names are OpenUI's in camel case: `interactiveAccentDefault` is the variable `--openui-interactive-accent-default`. The page still chooses light or dark with `mount({ theme })`; without `theme.dark`, dark mode takes the light values too.

```tsx
theme: { light: { interactiveAccentDefault: "#0a7d5a", invertedBackground: "#0a7d5a" } },
```

## Components

```tsx
import { defineComponent, library as baseLibrary, promptOptions } from "@ticoag/open-intelligent-ui/library";

export const library = baseLibrary.extend({ components: { add: [OrderStatus] } });
```

`src/library.tsx` in the template shows a whole component. The base library has layout, text, inputs, tables, charts, drawings, Mermaid diagrams, HTML pages and about 60 functions for computing in an answer; [pick a few](#fewer-components) for a shorter prompt. Export the library and its prompt options from one file: `npm run prompt` turns both into the system prompt for your server.

Only add parameters at the end of a component. Saved answers name them by position, so a change of order breaks old conversations.

An action defined with `defineAction` that the chat does not know reaches the page around it as `onEvent("action")`.

A component that sends something itself, such as a contact form, gets the open conversation and the backend's fetch, which carries the token:

```tsx
import { defineComponent, useChatFetch, useThreadId } from "@ticoag/open-intelligent-ui/library";

function Subscribe() {
  const threadId = useThreadId();
  const send = useChatFetch();
  return <button onClick={() => void send("https://api.example.com/subscribe", { method: "POST", body: JSON.stringify({ threadId }) })}>Keep me posted</button>;
}
```

### Follow-up questions

`FollowUps` offers the next question as up to three buttons. It is not in the base library: add it, and tell the model when to use it.

```tsx
import { FollowUps, library as baseLibrary } from "@ticoag/open-intelligent-ui/library";

export const library = baseLibrary.extend({ components: { add: [FollowUps] } });
```

A click sends the question as the user's next message. Only the buttons under the last answer work, and none while an answer is on the way or when the conversation is read-only.

### Fewer components

A chat that answers in a few words needs no charts or forms. `pickComponents` takes some components of a library and none of its functions, so the system prompt lists only those:

```tsx
import { FollowUps, library as baseLibrary, pickComponents } from "@ticoag/open-intelligent-ui/library";

export const library = pickComponents(baseLibrary, ["Card", "Title", "Text", "List", "ListItem", "Table"], { add: [FollowUps] });

// Write these yourself: the base promptOptions have examples with components and functions this library lacks.
export const promptOptions = {
  preamble: "Your entire reply is openui-lang code.",
  toolCalls: false, bindings: false, builtinFunctions: false,
  additionalRules: ["Write root first, then the parts in reading order, so the reply shows while it streams."],
  examples: [`root = Col([a, next])
a = Text("Take the train: it goes from centre to centre.")
next = FollowUps(["Which station?", "How early should I book?"])`],
};
```

The root component comes along. A name that is not in the library throws, and so does a component left with nothing to hold, such as `Svg` without its shapes. Components that take an action keep the library's actions.

The components are a large part of what a page downloads first: about 440 KB compressed with all of them. Give the build the same list and it leaves the others out, to about 285 KB with the six above:

```ts
// vite.config.ts
import { components } from "./src/components"; // the names that pickComponents gets too
export default defineConfig({ plugins: [react(), chat({ components })] });
```

Code highlighting, formulas and the icon set load when an answer first has one, with or without the list. An import from `@openuidev/react-ui` in the app's own code brings that package's single file along, with everything in it. Import by path instead, such as `@openuidev/react-ui/Button`, which is also the copy that the built chat uses.

### Photos and maps

`@ticoag/open-intelligent-ui/media` has the same exports with photos and a street map added. Import `media.css` as well, and tell the backend where to find photos and routes:

```tsx
backend: httpBackend({
  // …
  media: {
    photos: async (query) => (await fetch(`/api/photos?q=${encodeURIComponent(query)}`)).json(), // image addresses, best first
    route: async (stops, signal) => stops,                                                       // points along the streets
  },
}),
```

### A document beside the chat

An app can have one document that the user and the model both edit, such as an itinerary or an order. Undo and redo cover both. On a phone it opens over the chat.

```tsx
// src/document.ts
import { z } from "zod/v4";

export const schema = z.object({ title: z.string(), stops: z.array(z.string()) }); // every change must fit it
export const initial: z.infer<typeof schema> = { title: "", stops: [] };
```

```tsx
// src/library.tsx
import { documentFunctions, library as baseLibrary, promptOptions as basePrompt } from "@ticoag/open-intelligent-ui/library";
import { documentRules } from "@ticoag/open-intelligent-ui/server";

export const library = baseLibrary.extend({ functions: { add: documentFunctions } });
export const promptOptions = {
  ...basePrompt,
  additionalRules: [...(basePrompt.additionalRules ?? []), ...documentRules("a trip itinerary")],
};
```

```tsx
// src/app.tsx
import { defineApp, type DocViewProps } from "@ticoag/open-intelligent-ui";
import type { z } from "zod/v4";
import { initial, schema } from "./document";

function Itinerary({ data, change, readOnly }: DocViewProps<z.infer<typeof schema>>) {
  return <input value={data.title} readOnly={readOnly} onChange={(e) => change({ ...data, title: e.target.value })} />;
}

export const app = defineApp({
  // …
  document: { schema, initial, name: "Itinerary", icon: <span>🗺️</span>, view: Itinerary },
});
```

Give the model the tool [`save_doc`](docs/backend.md#shared-documents). The document appears with its first save, by the model or by a button in an answer. In an answer the document is `$doc`: `Text($doc.title)` stays current, and `Button("Rename", @Set($doc, @With($doc, {title: "Kyoto"})))` changes it without asking the model.

## On a website

One line puts a button in the corner of any page:

```html
<script async src="https://chat.example.com/loader.js" data-app=""></script>
```

To fill an element instead, or to talk to the chat:

```html
<div id="chat" style="height: 640px"></div>
<script src="https://chat.example.com/loader.js"></script>
<script>
  const chat = OIU.mount({
    target: "#chat",         // leave out for the button
    app: "",                 // a path on the chat's site, if it has several apps
    theme: "light",          // or "dark"
    getToken: () => fetch("/chat-token").then((r) => r.text()),
    thread: "t1",            // open this conversation
    readOnly: false,         // true: only to look at
    locale: "zh-CN",         // the reader's language, for the app's `localize`
    labels: { open: "打开聊天", close: "关闭聊天", title: "聊天" },  // the button and the frame, in it
    button: true,            // false: no corner button; open the panel from your own
    onEvent(name, data) {},  // open, close, sent, thread, error, doc, action, message
  });
  chat.say("Where is my order?");       // also load(), open(), close(), remove()
  chat.setContext({ product: 42 });     // what the user is looking at
</script>
```

- **Your own button.** With `button: false` the panel still opens in the corner, by `open()`, `say()` and `close()`, and the chat has a close button of its own, also on a computer. `close()` gives the focus back to what had it before. `onEvent("open")` and `onEvent("close")` say which it is.
- **Escape** closes the panel from inside the chat, unless a menu or a dialog there takes the key, or text is being composed.
- **Before it opens.** `load()` fetches the chat without opening it, for example when the pointer reaches your button. `say`, `setContext` and `getToken` work before the panel was ever opened: `say` opens it and sends once the chat, and the conversation named by `thread`, are there.
- **The conversation.** `onEvent("thread", { threadId })` says which conversation is open, `null` for a new one. Keep it, and give it to `mount` as `thread` next time. If the backend answers 404 for it, the chat starts a new one and says so.
- **Analytics.** `onEvent("sent", { threadId, first })` says that the backend took a message of the user's, typed, clicked or said by your page, and whether it was the first of its thread. A refused one (4xx, 5xx) does not count. The words are not passed on.
- **Which sites.** Only pages on the chat's own origin can embed it, because a page can ask questions for the user. List others in `embedOrigins`; `"*"` allows any. To keep other sites from framing the page at all, also send `Content-Security-Policy: frame-ancestors 'self' https://www.example.com`.
- **Token.** Each request to your backend carries what `getToken` returns as `Authorization: Bearer`.
- **Actions.** `onEvent("action", { name, params })` is an action of an answer that the chat leaves to the page. The model wrote the parameters: check them.
- **Look.** Set `--oiu-color`, `--oiu-icon-color` and `--oiu-bottom` on the page to change the button.
- **When it fails,** the button or frame goes away. The reason is in the console and in `onEvent("error", reason)`.
- **Saved chats.** Browsers keep an embedded page's storage apart for each site, and Safari may clear it. Give the backend a `storage` if conversations must last.

## On a phone and in an app

Open the chat's address. `?thread=<id>` opens a conversation, `&readonly` shows it with nothing to write in, and `&locale=zh-CN` picks the language. That only hides the controls: your backend must refuse writes itself.

In a WebView, sign the user in with a code that works once:

```tsx
import { sessionFetch } from "@ticoag/open-intelligent-ui";

const send = sessionFetch("https://api.example.com/session");
// …
backend: httpBackend({ url: "https://api.example.com/chat", format: openAIResponses, fetch: send }),
```

The app opens `https://chat.example.com/?code=<code>`. The chat takes the code out of the address and trades it for a token. [The backend](docs/backend.md#signing-in-with-a-one-time-code) has the details. Give `restStorage` and `restDocs` the same `fetch`.

- **Back button.** Let it go back in the WebView while that is possible (`canGoBack`), and close the chat otherwise. It then closes a document that covers the chat first.
- **Links** open in a new window: the app decides where they go.
- **Results** such as a booking go through your server. A mini program gets `postMessage` only when the user leaves or shares the page.

## License

MIT
