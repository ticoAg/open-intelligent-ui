# Open Intelligent UI

**An open-source implementation of the "Intelligent UI" experience introduced in ChatGPT, built on [OpenUI](https://openui.com).**

**[Try the live demo](https://www.openui.com/demo/intelligent-ui)**

In ChatGPT's Intelligent UI, a request such as "plan a day in San Francisco" returns an interactive answer (a map, photographs and an editable itinerary) rather than text. This repository reproduces that experience with open-source components, so that the same kind of interface can be built, modified and shipped inside any application.

[OpenUI](https://github.com/thesysdev/openui) is an open standard for Generative UI.

> This project is independent and is not affiliated with or endorsed by OpenAI. "Intelligent UI" refers to the ChatGPT feature that this demo recreates.

## Demo video

ChatGPT's Intelligent UI (left) and this project (right) answering the same request. Select the image to play the video.

[![ChatGPT and OpenUI side by side, each showing a one-day San Francisco route with photos and a map](docs/openui-chatgpt-comparison.jpg)](docs/openui-chatgpt-comparison.mp4)

## What's in the demo

The model streams OpenUI Lang 1.0, and the app renders it with a library of primitives the model arranges itself: no layout is fixed in the components. The primitives and `@functions` come from the [`@openuidev/intelligent-ui-library`](https://www.npmjs.com/package/@openuidev/intelligent-ui-library) component library, and `src/lib/library.ts` extends it (`library.extend`) with what only this app can do: `SearchImage`, `Map` with `MapMarker`, `Mermaid`, an `HtmlView` that shows its page while it streams, and `@CopyToClipboard`. The components have light and dark tokens, but only `/gallery` (and the benchmark's `/preview`) switch to dark; the chat is light only:

- **Layout:** `Col`, `Row`, `Box` (background, radius, border, sizes, flex), `Grid`, `Card`, `Carousel` (a scrolling, snapping row), `Popover`, `Divider`, `Spacer`.
- **Text:** `Title`, `Text` (inline **bold**, *italic*, `code`, links), `Caption`, `Label`, `Badge`, `Link`, `List` and `ListItem` (bullets, numbers, a timeline), `Markdown`.
- **Inputs:** `Button`, `IconButton`, `Pressable`, `Input`, `TextArea`, `Select`, `SegmentedControl`, `Slider`, `Checkbox`, `RadioGroup`, `DatePicker`, `Timer` (a countdown), `Form`. Each input's first argument is its value, usually a `$variable` other statements read.
- **Media and data:** `SearchImage` (a photo the app finds for a query, like ChatGPT's server-resolved images), `Image` (a given URL), `Icon` (lucide names), `Table` (cells may be components), `Chart` (bar, line, area, pie, donut, scatter), `Map` with `MapMarker` ([MapLibre GL](https://maplibre.org), category filter, expansion, a street route), `Mermaid` diagrams ([mermaid](https://github.com/mermaid-js/mermaid)), and `YouTube`.
- **More text and play:** `Text` takes a list mixing strings and inline components; `Quote`, `Code` (with copy) and `Math` (KaTeX); `Flashcard` (flips) and `Celebration` (confetti when a condition turns true).
- **Drawing:** `Svg` with `G`, `Circle`, `Ellipse`, `Rect`, `Line`, `Path`, `Polyline`, `Polygon` and `SvgText`, whose attributes take expressions so state can move them; `HtmlView` runs an HTML page (a game, a canvas) in a sandboxed iframe.

- **Functions:** 59 generic `@functions` (from the component library) next to the 1.0 built-ins, so an answer can compute with its own state: lists (`@Append`, `@Remove`, `@Update`, `@Toggle`, `@Includes`, `@Range`, `@Chunk`, `@Shuffle`, ...), numbers (`@Pow`, `@Random`, `@Clamp`, `@Percent`, `@Allocate` for splits that add up to the cent, `@Payment` for loans, `@Convert` for units), text (`@Format`, `@Join`, `@Split`, `@Replace`, `@Capitalize`, `@Plural`, `@Duration`, `@Default`), colors (`@MixColor`), dates (`@Today`, `@FormatDate`, `@AddDays`, `@AddMonths`, `@DaysBetween`, `@MonthsBetween`, `@StartOf`) and data for dashboards (`@GroupBy`, `@Pivot`, `@Top`, `@Between`, `@Bucket`, `@Cumulative`, `@MovingAvg`, `@Change`, `@Histogram`, `@Stats`). A bad argument makes a call evaluate to null, as in 1.0.
- **Actions:** `@CopyToClipboard(text)`, for copying a shopping list or a split.

The dev-only page `/gallery` renders hand-written programs: a working answer for each of the 16 Intelligent UI examples (from the 7-speed bike to the arcade game), two dashboards over demo data, the prompt's worked examples, and programs that exercise every component.

## Setup

Requires Node 24.

```bash
cp .env.example .env
npm install
npm run generate:apiKey   # writes THESYS_API_KEY to .env
npm run dev
```

Open http://localhost:3000 and try: `I'm in San Francisco for a day, plan a sightseeing route for me`

| Variable | Required | Purpose |
| --- | --- | --- |
| `THESYS_API_KEY` | Yes, unless using a direct API | OpenUI Cloud (Gateway) key, used only on the server. |
| `THESYS_MODEL` | No | A `{provider}/{model}` id. Defaults to `openai/gpt-6.1-sol`. |
| `THESYS_BASE_URL` | No | The Gateway's Responses endpoint. Defaults to `https://api.thesys.dev/v1/embed`. |
| `LLM_BASE_URL` | No | Use any OpenAI-compatible Chat Completions API directly instead of Cloud, e.g. `https://openrouter.ai/api/v1`; see [Use any OpenAI-compatible API](#use-any-openai-compatible-api). |
| `LLM_API_KEY` | With `LLM_BASE_URL` | That API's key. |
| `LLM_MODEL` | With `LLM_BASE_URL` | The model id it serves, e.g. `openai/gpt-6.1-sol` on OpenRouter. |
| `LLM_REASONING_EFFORT` | No | Reasoning effort for both paths. Defaults to `low` (about five times faster to the first line of UI on gpt-6.1-sol, same quality); `default` sends none. The production deployment sets `medium` in its workflow. |
| `ANYSEARCH_API_KEY` | No | Lets the main chat search the web, with `LLM_BASE_URL` or Ollama; see [Web search](#web-search). |
| `WEB_SEARCH` | No | `anysearch` turns web search on without a key (20 calls a day). |
| `MODEL_PROVIDER` | No | Set to `ollama` to run a local model instead of Gateway; see [Run with a local model](#run-with-a-local-model-ollama). |
| `OLLAMA_MODEL` | No | The Ollama model to use. Defaults to `qwen3.8:27b`. |
| `OLLAMA_BASE_URL` | No | Ollama's OpenAI-compatible endpoint. Defaults to `http://localhost:11434/v1`. |

## Use any OpenAI-compatible API

Set `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_MODEL` to skip OpenUI Cloud and call a model directly, for example through OpenRouter:

```bash
LLM_BASE_URL=https://openrouter.ai/api/v1
LLM_API_KEY=sk-or-...
LLM_MODEL=openai/gpt-6.1-sol
```

`/api/chat` then builds the full OpenUI 1.0 system prompt on the server, from the same library spec and prompt options (`generateSystemPrompt`), streams Chat Completions and relays the text as Responses events, so the browser is unchanged. The Ollama variables below are shortcuts for the same path. Cloud's correction step is not there. The server corrects one common mistake itself, `@Max(a, b)` or `@Min(a, b)` where the function takes a list (see `src/lib/answer-fixes.ts`); the rest is rendered as written.

When a provider streams reasoning text or a reasoning summary, the chat, chess and Clash pages show it as plain text in a collapsible panel. The panel closes when the answer starts. This text stays in memory for the current conversation view. It is excluded from saved messages and follow-up requests. Providers that send only an answer show no panel. On OpenUI Cloud the app asks for a reasoning summary, and asks again without one if the model refuses it.

## Web search

With `ANYSEARCH_API_KEY` (or `WEB_SEARCH=anysearch`) set, the model behind `LLM_BASE_URL` or Ollama can call two tools before it answers: `web_search` and `read_page`, both through [AnySearch](https://www.anysearch.com/docs). The model must support tool calls. The queries and page addresses go to AnySearch. The chat shows the reasoning, each call and its sources above the answer, in the order they happened.

The code is in `src/lib/agent/`. `run.ts` is the agent: it asks the model, runs the tools it calls and asks again, up to three rounds, and sends everything out as Responses events. It does not depend on OpenUI, so it can move to a service of its own when a task outlives one request, such as deep research. To add a tool, write an `AgentTool` and pass it in `chat-handler.ts`.

`read_page` opens only addresses from the current search results or from the user's own messages, so text on a page cannot make the model send the conversation somewhere else.

## Run with a local model (Ollama)

The demo can also run on a local model through [Ollama](https://ollama.com), with no API key required.

It works with any OpenAI-compatible local server (Ollama, LM Studio) via `OLLAMA_BASE_URL`.

1. Install Ollama and pull a model. The default is `qwen3.8:27b` (about 18 GB, best with 32 GB of memory or more); `gpt-oss:20b` and `qwen3:8b` are smaller alternatives.

   ```bash
   ollama pull qwen3.8:27b
   ```

2. Give the model a larger context window. The OpenUI prompt for this app is about 8,000 tokens, and Ollama's default window is 4,096, which silently cuts the prompt and produces broken output. Either start Ollama with a larger default:

   ```bash
   OLLAMA_CONTEXT_LENGTH=32768 ollama serve
   ```

   or create a model variant with a larger window and use its name as `OLLAMA_MODEL`:

   ```bash
   printf 'FROM qwen3.8:27b\nPARAMETER num_ctx 32768\n' > Modelfile
   ollama create qwen3.8-32k -f Modelfile
   ```

3. In `.env`, set `MODEL_PROVIDER=ollama` (and `OLLAMA_MODEL` to use another model), then `npm run dev`.

What changes with a local model:

- **No output correction.** Gateway validates and corrects the generated OpenUI Lang; locally, apart from the `@Max` and `@Min` fix above, the model's output is rendered as written, so larger models give better results.
- **Speed depends on your hardware.** The first request after Ollama loads the model has to read the whole prompt; later requests reuse it and are much faster. For reasoning models, `LLM_REASONING_EFFORT=low` cuts the wait considerably. 
## How it works

- **Generation.** `/api/chat` calls OpenUI Gateway's Responses API with `generateSystemPrompt({ cloud: true })`, so Gateway validates and corrects the generated OpenUI Lang against this app's component library. No search tool is sent: `SearchImage` finds its own photo (see Photos below), so the model never announces a search that shows nothing. Requests ask for low reasoning effort (`LLM_REASONING_EFFORT`).
- **Shared documents.** `/chess` and `/trip` give the model a tool that this server runs, so they call Gateway's Chat Completions API instead.
- **Chat Completions.** OpenUI Gateway also supports the Chat Completions API, and OpenUI works with either. This example uses the Responses API because Gateway's hosted tools are available only there. The browser side of a protocol is one `ChatFormat`; see [Use it in your own project](#use-it-in-your-own-project).
- **Streaming.** The chat shows an answer once its `root = ...` line arrives, and some models write that line last. Until then `src/lib/answer-preview.ts` adds a temporary root listing the finished components, so they appear as they stream; the model's own root replaces it. The temporary lines are left out of saved messages and follow-up requests.
- **Live diagrams and pages.** `Mermaid` redraws with each finished line and closes blocks that are still open, such as a `subgraph` without its `end`; a step it cannot draw keeps the drawing before it. `HtmlView` writes its sandboxed page into the browser's own streaming parser (`document.write`), so elements show as they arrive and each script runs once, when its end tag does. `load` fires when the page is finished: after its last `</script>` or `</html>` and a short pause, or with the end of the answer. Mermaid is downloaded with the first diagram.
- **Live text.** `Markdown` and `Text` close half-written marks while they stream (`**Alf` shows as bold), with [remend](https://github.com/vercel/streamdown), and `Markdown` draws its ```` ```mermaid ```` blocks. A model that answers in Markdown instead of OpenUI Lang is shown as Markdown.
- **State.** Inputs bind to `$variables` (`Slider($price, 0, 100)`), and any statement that reads them updates as the user interacts. Buttons and `Pressable` run `@Set`, `@Reset`, `@ToAssistant`, `@OpenUrl` and `@CopyToClipboard` steps.
- **Working tools.** The prompt options in `src/lib/prompt-options.ts` (rules and worked examples) teach the model to answer with a tool that works in the page: lists and inputs live in `$variables`, everything shown is computed from them with `@functions`, and buttons change them with `@Set`, instead of sending a form back to the assistant. `@Each` maps a list into rows, e.g. `@Each(@Range(0, $years + 1), "y", {year: y, balance: $p * @Pow(1 + $r / 100, y)})`.
- **Photos.** `SearchImage` asks the app's media source (`src/lib/media.ts`), here `/api/wiki` for the lead photo of the Wikipedia article titled like the query, then `/api/image-search` for Wikipedia and Wikimedia Commons results whose titles match it.
- **Threads.** Threads and messages, including what the user typed or ticked in an answer, are kept in the browser's localStorage (`src/lib/chat-storage.tsx`), so they survive switching threads and reloading.
- **Map data.** Street geometry comes from `/api/street-route`, which validates input and caches results from the public OSRM demo server's driving profile: a road overview, not walking or transit directions. When it's unavailable, a labelled direct connection is drawn instead.
- **Theme.** Answers are themed by the component library's `ThemeProvider`, which each page sets to its light or dark mode. The app's own components (SearchImage, the map, the coach and chess pieces) use the tokens in `src/lib/components/theme.css`, with a dark set under `data-theme="dark"`. The chat shell is styled in `src/app/globals.css`.

## Use it in your own project

The chat is a package, [`packages/chat`](packages/chat/README.md): a front end for any backend, as a widget on a website, a page, a phone page or in an app's WebView. This site's four chats are built on the same code.

- [The package](packages/chat/README.md): start a project, define an app, add components, embed it
- [The backend](packages/chat/docs/backend.md): every request the chat sends and what it expects back

An app is one `defineApp`, here in `src/apps/`. `httpBackend` names its backend and the `ChatFormat` it speaks. A `ChatFormat` (`src/lib/chat-format.ts`) is one protocol: how the conversation is sent, and how the stream becomes [AG-UI](https://docs.ag-ui.com) events. Streaming previews, the reasoning trace, saved threads and components work on those events, so a new protocol is one object.

The package is not on npm yet. `npm pack ./packages/chat` builds it into a file that `npm install` takes. The source stays in `src/lib`; `packages/chat/src` only says what is public.

### Roadmap

- [x] OpenAI Responses, and services compatible with it
- [ ] Anthropic Messages
- [ ] Claude Managed Agents: its own session events, so a format of its own; send only the new message, resume after a disconnect, confirm tool calls
- [ ] AG-UI, LangGraph and Vercel AI: OpenUI ships adapters for them, not yet tried here
- [ ] Workflow services with their own events, such as Dify

## Embedding this site's chats

`/loader.js` puts any of them on a page, as [the package](packages/chat/README.md#on-a-website) describes; the app is `chess`, `clash`, `trip` or empty for the main chat. Other origins that may embed them are listed at build time: `NEXT_PUBLIC_EMBED_ORIGINS=https://shop.example.com,https://www.example.com`. `examples/embed.html` is a page to try it with.

### Static hosting

`npm run build:static` writes the pages and `loader.js` to `out/`, for any web server or CDN. The API routes are not part of it: set `NEXT_PUBLIC_API_URL` to the server that has them, which must allow the chat's origin (CORS), or serve both from one origin.

## Project structure

| File | Purpose |
| --- | --- |
| `src/app/layout.tsx` | Root layout: page metadata, the Inter font and `globals.css`. |
| `src/app/page.tsx` | The chat page; `/chess`, `/clash` and `/trip` are the same with another app. |
| `public/loader.js`, `src/lib/host.ts` | The two sides of [embedding](packages/chat/README.md#on-a-website): the script on the host page, and the chat it opens. |
| `src/apps/` | One file per app: its component library, backend, welcome screen and starter prompts. `site.tsx` is what they share. |
| `packages/chat/` | [The package](packages/chat/README.md): its public entries, documents, the template for new projects and the command that copies it. |
| `src/lib/chat-app.tsx` | `defineApp`, and the `Chat` that renders any app through `AgentInterface`. |
| `src/lib/chat-backend.ts`, `chat-format.ts`, `media.ts` | What an app needs from a server (`site-media.ts` is this site's part); see [the backend](packages/chat/docs/backend.md). |
| `src/lib/shared-doc.ts`, `chat-doc.tsx` | [Shared documents](packages/chat/README.md#a-document-beside-the-chat): saving, conflicts and undo; and the chat's side, with the pane and `$doc`. |
| `src/lib/chat.css`, `src/app/globals.css` | The layout of the chat and the document; the CSS reset of this site's pages. |
| `src/app/api/chat/route.ts` | Chat endpoint. Validates the request, forwards the conversation to OpenUI Cloud (or, with `LLM_BASE_URL` or the Ollama variables, to any OpenAI-compatible API with the prompt built here), and streams the response back. |
| `src/app/api/street-route/route.ts` | Street geometry between stops from OSRM, cached on the server. |
| `src/app/api/wiki/route.ts` | Wikipedia lookup: the lead photos (and coordinates) of an article, cached on the server. |
| `src/app/api/image-search/route.ts` | Photo search for `SearchImage`: matching Wikipedia lead images, then Wikimedia Commons, cached on the server. |
| `src/app/gallery/` | The dev-only `/gallery` page and its OpenUI Lang programs; `tool-programs.ts` holds the 16 examples and the dashboards. |
| `src/app/preview/` | A dev-only page that renders one program handed in by a script, for the benchmark's screenshots. |
| `src/lib/library.ts` | The app's component library: `@openuidev/intelligent-ui-library` extended with `SearchImage`, `Map`, `MapMarker` and `@CopyToClipboard`. |
| `src/lib/actions.ts` | The `@CopyToClipboard` action and its handler. |
| `src/lib/demo-data.ts` | Demo data tools (`get_orders`, `get_tickets`, `get_traffic`) for Query-backed dashboards: their specs for the prompt and a function-map tool provider. |
| `src/lib/prompt-options.ts` | The prompt options: the component library's rules and examples, with the photo and map rules rewritten for `SearchImage` and `Map`, and a dashboard variant with the demo data tools. |
| `src/lib/components/` | The app's own components: `SearchImage`, the map in `map/`, and their styles and tokens. |
| `src/generated/spec.json` | Library spec sent to Gateway in the system prompt. Regenerate with `npm run generate` after changing a component schema. |
| `src/generated/system-prompt.txt` | The full system prompt for the library; `dashboard-system-prompt.txt` adds the demo data tools. Regenerate with `npm run prompt`. |
| `scripts/bench/` | The benchmark: 16 example prompts and 8 dashboard prompts, run against a model and checked; see [Benchmark](#benchmark). |
| `docs/openui-chatgpt-comparison.mp4` | Side-by-side video of ChatGPT and this project; `docs/openui-chatgpt-comparison.jpg` is its README preview. |
| `.env.example` | The environment variables to copy into `.env`. |

## For designers

`npm install && npm run dev`, then open http://localhost:3000/gallery. It needs no API key: every example and component renders from hand-written programs, with Light and Dark at the top right. Check phone width too.

- **Components** come from `@openuidev/intelligent-ui-library`, styled there. The app's own are in `src/lib/components/` (`search-image.tsx`, styled by `components.css`, and `map/`), plus the coach and chess pieces in `src/lib/coach/` and `src/lib/chess/`.
- **Tokens** (colors, type, radii, spacing) are in `src/lib/components/theme.css`, with the dark set under `[data-theme="dark"]`. The chat shell around answers is styled in `src/app/globals.css`.
- **`/gallery`** is the design surface: "Working tools" holds the 16 examples and two dashboards, "Components" one program per component.

How anything looks can change freely. What the model writes must keep working, so keep these as they are, or regenerate the prompt (`npm run generate && npm run prompt`) and tell whoever owns it:

- component and `@function` names, the order of their arguments, and option values such as Button's `"solid" | "outline" | "soft" | "ghost"`;
- the color names a model can use: `ink`, `muted`, `faint`, `surface`, `info`, `success`, `warning`, `danger`, `purple`, `pink`, `chart1` to `chart6`.

## Checks

```bash
npm run generate && npm run prompt   # after changing a component schema, a function or the prompt options
npm test                             # the functions, and every gallery program and prompt example parsed by the 1.0 parser
npm run typecheck
npm run build
npm run build:static                 # the same pages without the API routes
npm run build:package                # the package, into packages/chat/dist
```

Then open `/gallery` (`npm run dev`), switch between light and dark, and try it at phone width.

## Self-hosted deployment

In `ticoAg/open-intelligent-ui`, pushes to `main` and manual runs on `main` use the repository runner labeled `open-intelligent-ui-prod`. The workflow installs locked dependencies, runs the tests, fetches optional card images and builds with `OAI_STANDALONE=1`. Keep this runner restricted to trusted workflows. Review changes to workflows and build scripts before approving external contributions.

The Linux host supplies Node 24, npm, Git, rsync, curl and systemd. The runner writes alternating releases under `/srv/open-intelligent-ui` and can restart only `open-intelligent-ui.service`. The service runs `node server.js` in `current` as a separate user on `127.0.0.1:3217`. A failed health check restores the previous release when available. Check the deployed commit in `current/REVISION`.

Configure the model using the variables above in the root-only file `/etc/open-intelligent-ui/app.env`, then restart the service. Keep credentials out of the repository and build environment. The chat endpoints have no user authentication, so restrict access before enabling a metered model.

## Benchmark

`scripts/bench/run.mjs` sends the 16 example prompts (with `system-prompt.txt`) and 8 dashboard prompts (with `dashboard-system-prompt.txt`) to a model on any OpenAI-compatible endpoint, saves each answer, checks it with the 1.0 parser, flags `@names` and components the library does not have, and screenshots each answer in light and dark at 390 and 1280 px through `/preview`. The key is read from an environment variable at run time.

```bash
npm run dev   # in another terminal, for the screenshots
PLAYWRIGHT_CORE=/path/to/playwright-core CHROME=/path/to/chrome-headless-shell \
  OPENROUTER_API_KEY=... npm run bench -- --model <id> --base-url https://openrouter.ai/api/v1 --key-env OPENROUTER_API_KEY
npm run bench -- --fake                 # the hand-written programs stand in for the model
npm run bench -- --answers <dir>        # re-check and re-shoot saved <id>.oui answers
```

Results go to `bench-out/<model>-<time>/`: `answers/`, `shots/`, `report.json` and `report.md`. Other options: `--only id,id`, `--kind tool|dashboard`, `--widths`, `--no-shots`, `--concurrency`, `--temperature`, `--max-tokens`, `--app`.

## License

[MIT](LICENSE)

## Clash Royale deck coach (`/clash`)

A second chat at `/clash` that answers Clash Royale questions with live card UI: decks held in a `$deck` variable, tap-to-swap benches, an elixir meter and deck health checks that recompute on every swap without another model call.

- Card data: `src/lib/coach/cards.ts` (hand-written table of names, elixir, rarity, type, roles; may lag balance changes).
- Components: `GameCard`, `ElixirMeter`, `DeckSummary` in `src/lib/coach/components.tsx`.
- Card art: `npm run cards:art` copies card images from [RoyaleAPI/cr-api-assets](https://github.com/RoyaleAPI/cr-api-assets) into `public/cards/` (gitignored, Supercell fan content). Vercel builds run it first (`vercel.json`), so deployments have the art without it being committed. Without them, tiles fall back to rarity colors and monograms.
- Functions: `@Elixir`, `@CardInfo`, `@DeckStats`, `@CardsWith`, `@SwapCard`.
- Battle sim: `DeckSim` (`src/lib/coach/sim.ts`) plays 150 seeded 3-minute matches against each of 8 archetypes, with elixir, a cycling 4-card hand and rules of thumb for which cards answer which threats, scored against a baseline ladder deck. It reruns on every swap and shows what changed. A toy model, not real match data.
- Playable arena: `Arena` embeds `public/arena/` (a sandboxed iframe) so the user can battle the current deck against an archetype AI: towers, river and bridges, elixir, a cycling hand, spells, buildings and spawners, 3 minutes plus overtime. Unit stats in `public/arena/cards.js` are approximate. Restarts with the new deck on every swap.
- Prompt: `src/lib/coach/prompt-options.ts`; API route `src/app/api/clash/route.ts` shares `src/lib/chat-handler.ts` with `/api/chat`.
- Prompt: edit `src/lib/coach/prompt-options.ts`; `src/generated/coach-system-prompt.txt` is the full prompt it produces, kept for reading and reviewing changes (the route builds the same prompt at runtime).
- After changing the library or prompt: `npm run generate && npm run prompt`.

Fan-made demo, not affiliated with or endorsed by Supercell.

## Chess coach (`/chess`)

A chat at `/chess` with a playable board beside it. The game is a [shared document](packages/chat/README.md#a-document-beside-the-chat) (`src/lib/chess/document.ts`): the coach sets it up, the user plays on it, and the position checks in the answers recompute on every move without another model call. The coach sees the game as it stands with each question.

- Board modes: `view` (a diagram with arrows and highlights), `free` (move both sides), `computer` (play one side against a small built-in engine at easy, medium or hard) and `line` (play one side of an opening or puzzle solution; the board answers with the other side, rejects wrong moves and can show a hint).
- Rules: [chess.js](https://github.com/jhlywa/chess.js) checks moves, check, mate and draws. The engine in `src/lib/chess/position.ts` is a short alpha-beta search (material, piece-square tables, captures and checks), good for sparring and hints, not deep analysis.
- Components for the answers: `ChessBoard`, `MoveList`, `PositionSummary`, `EvalBar`, `ChessPiece` in `src/lib/chess/components.tsx`. Pieces are Unicode glyphs, so there are no image assets.
- Functions: `@Fen`, `@Position`, `@LegalMoves`, `@PlayMove`, `@LineProgress`, `@BestMove`, `@Score`.
- Prompt: edit `src/lib/chess/prompt-options.ts` (an opening trainer, a sparring game and a puzzle as worked examples); `src/generated/chess-system-prompt.txt` is the full prompt it produces, kept for reading and reviewing changes (the route builds the same prompt at runtime). API route `src/app/api/chess/route.ts`; `/preview?library=chess` renders a program with this library.
- After changing the library or prompt: `npm run generate && npm run prompt`.

## Trip planner (`/trip`)

A chat at `/trip` with an itinerary beside it: a map, and the stops of each day, which the user can reorder, move to the next day or remove. It is the second [shared document](packages/chat/README.md#a-document-beside-the-chat), with a shape nothing like a chess game: `src/lib/trip/` and `src/apps/trip.tsx` are all of it.
