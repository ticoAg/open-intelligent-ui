# The backend

The chat runs in the browser and stores nothing on a server. Your backend does the rest, in any language. Only the first endpoint is required; add the others when you need what they give.

| Endpoint | Gives | Turned on by |
|---|---|---|
| [`POST /chat`](#answers) | Answers | `httpBackend({ url })` |
| [`/threads/…`](#conversations) | Conversations that follow the user to other devices | `storage: restStorage(…)` |
| [`GET`, `PUT /threads/{id}/doc`](#shared-documents) | The document beside the chat, kept on the server | `docs: restDocs(…)` |
| [`GET /threads/{id}/events`](#replies-from-people) | Replies from people | `events` |
| [`POST /session`](#signing-in-with-a-one-time-code) | Sign-in from an app's WebView | `fetch: sessionFetch(…)` |

You give the chat the addresses. What follows `/threads` is fixed.

```tsx
import { hostFetch, httpBackend, openAIResponses, restDocs, restStorage } from "@ticoag/open-intelligent-ui";

const api = "https://api.example.com";

backend: httpBackend({
  url: `${api}/chat`,
  format: openAIResponses,
  storage: restStorage({ baseUrl: `${api}/threads`, messageFormat: openAIResponses.messages, fetch: hostFetch }),
  docs: restDocs({ baseUrl: `${api}/threads`, fetch: hostFetch }),
  events: (threadId) => `${api}/threads/${threadId}/events`,
}),
```

`hostFetch` adds the token of the page the chat is embedded in. Where the user [signs in with a code](#signing-in-with-a-one-time-code), use `sessionFetch` in all three places, and as `fetch` of `httpBackend`.

## For every request

- **Who is asking.** With a token, every request carries `Authorization: Bearer <token>`. The token comes from the page the chat is embedded in (`getToken`) or from [`POST /session`](#signing-in-with-a-one-time-code). Find the user by the token, never by anything else in the request, and check that the thread is theirs.
- **A token that is missing, wrong or expired** is status 401. The chat gets a new one and sends the request once more. Use 401 for nothing else; in particular, do not pass on a 401 from the model's service. A thread of another user is 404.
- **An error** is any other status of 400 or more with `{ "error": { "message": "…" } }`. The user reads the message.
- **Another origin.** If the chat and the backend are on different origins, send these headers on every response, errors included. Browsers first ask with an `OPTIONS` request, which carries no token: answer it with 204 and the same headers, before you check anything.

```
Access-Control-Allow-Origin: https://chat.example.com
Access-Control-Allow-Headers: Authorization, Content-Type, Last-Event-ID
Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE
Vary: Origin
```

`Allow-Origin` names one origin. For several, compare the request's `Origin` with your list and send it back.

## Answers

`POST /chat` takes a question and streams the answer.

```json
{
  "threadId": "0b7c…",
  "runId": "5f1e…",
  "messages": [
    { "type": "message", "role": "user", "content": "Where is my order?" },
    { "type": "message", "role": "assistant", "content": "root = Col([Text(\"Which one?\")])" },
    { "type": "message", "role": "user", "content": "1042" }
  ],
  "tools": [],
  "context": []
}
```

- `threadId` is the `id` from [`/threads/create`](#conversations). Without those routes the browser makes it up, and you have not seen it before.
- `messages` is the whole conversation, as the `input` of OpenAI's [Responses API](https://platform.openai.com/docs/api-reference/responses). `content` is a string or a list of parts with a `text`. It also has the earlier tool calls (`function_call` and `function_call_output` items), which you can leave out.
- `context` is what the page around the chat said the user is looking at: `[{ "description": "…", "value": "<JSON>" }]`. Treat it as something the user wrote.
- `doc` is there if the app has a [shared document](#shared-documents).

Put your system prompt in front of the messages. `npm run prompt` in the app writes it to a file: it teaches the model the components with their parameters, so use the one made from the same version of the app. Never take a system prompt, a model name or a role other than `user` and `assistant` from the request.

The answer is a stream of server-sent events with `Content-Type: text/event-stream`. Each is one line, `data: ` and a JSON object, followed by an empty line. These are events of the Responses API, so you can pass on what that API streams. If your model speaks something else, write them yourself; this is a complete answer:

```
data: {"type":"response.output_text.delta","item_id":"1","delta":"root = Col([Text(\"It arrives"}

data: {"type":"response.output_text.delta","item_id":"1","delta":" tomorrow.\")])"}

```

| Event | Meaning |
|---|---|
| `{"type":"response.output_text.delta","item_id":"1","delta":"…"}` | More of the answer, exactly as the model wrote it. Keep one `item_id` for the whole text. |
| `{"type":"response.reasoning_text.delta","delta":"…"}` | More of the model's [reasoning](#reasoning-and-tools). `response.reasoning_summary_text.delta` works too. |
| `{"type":"response.output_item.added","item":{"type":"function_call","id":"a","call_id":"a","name":"find_order","title":"…","summary":"…"}}` | A tool runs. `title` and `summary` are optional. |
| `{"type":"response.function_call_arguments.delta","item_id":"a","delta":"…"}` | Its arguments. Optional. |
| `{"type":"response.function_call_arguments.done","item_id":"a"}` | They are complete. |
| `{"type":"response.output_item.added","item":{"type":"function_call_output","id":"b","call_id":"a","output":"…","title":"…","summary":"…","status":"failed"}}` | Its result. `title`, `summary` and `status` are optional. |
| `{"type":"error","message":"…"}` | The answer failed. The text so far stays. |

All other events are ignored. End the response when the answer is complete.

- Send each event at once. Behind nginx, add the header `X-Accel-Buffering: no`.
- When the user stops an answer, the connection closes: stop the model too.
- Text after a tool call is a new message: give it a new `item_id`.
- **Status 204** says that the question is taken and no answer follows now, because [a person will reply](#replies-from-people).

### Reasoning and tools

Reasoning and tool calls show between the question and the answer. They are open while the answer is on the way and fold into one line once it is complete; a reader who opens or closes it decides from then on. Nothing shows when there is neither.

Each call is one line: in progress, done or failed, then its `title` and, if there is one, its `summary`. Both are your own words for the reader, in their language; a later one replaces an earlier one, so the result can say what came of it. Without a `title` the line is named after the tool, such as "Used find order", unless the app's `toolLabels` name it.

- A call is done once its `function_call_output` arrives, and failed if that has `"status": "failed"`. **Send an output for every call:** one that still has none when the answer ends, fails or is stopped shows as failed.
- Arguments and results are not shown, unless the app sets `toolDetails`. They still reach the browser, so where they are not for the reader, leave out the arguments, in the stream and in the history, and send an empty `output`.

A complete answer with both:

```
data: {"type":"response.reasoning_text.delta","delta":"Order 1042. "}

data: {"type":"response.reasoning_text.delta","delta":"I look it up, then ask the carrier."}

data: {"type":"response.output_item.added","item":{"type":"function_call","id":"c1","call_id":"c1","name":"find_order","title":"Looking up your order"}}

data: {"type":"response.output_item.added","item":{"type":"function_call_output","id":"o1","call_id":"c1","output":"","title":"Found your order","summary":"Shipped yesterday"}}

data: {"type":"response.output_item.added","item":{"type":"function_call","id":"c2","call_id":"c2","name":"track_parcel","title":"Asking the carrier"}}

data: {"type":"response.output_item.added","item":{"type":"function_call_output","id":"o2","call_id":"c2","output":"","status":"failed","summary":"The carrier did not answer"}}

data: {"type":"response.output_text.delta","item_id":"m1","delta":"root = Col([Text(\"It shipped yesterday."}

data: {"type":"response.output_text.delta","item_id":"m1","delta":"\")])"}

```

Try it without the chat, with an `Authorization` header if you check one:

```bash
curl -N https://api.example.com/chat -H 'Content-Type: application/json' \
  -d '{"threadId":"t1","runId":"r1","messages":[{"type":"message","role":"user","content":"Hello"}],"tools":[],"context":[]}'
```

## Conversations

Without these routes, conversations stay in the user's browser.

| Request | Answer |
|---|---|
| `GET /threads/get` | `{ "threads": [thread, …], "nextCursor": "…" }`, newest first, about 20 at a time. Leave out `nextCursor` on the last page; the next one is asked for with `?cursor=`. |
| `POST /threads/create` with `{ "messages": [first question] }` | The new thread. The question itself then comes with `POST /chat`, so do not store it here. |
| `GET /threads/get/{id}` | A list of the thread's messages, oldest first |
| `PATCH /threads/update/{id}` with the thread | The thread. Only the title can have changed |
| `DELETE /threads/delete/{id}` | Anything. Without it, set `deleteThreads: false` in the app |

A thread that is gone, or is not the user's, is status 404 at `/threads/get/{id}`: a chat that was asked to open it starts a new one.

A thread is `{ "id": "t1", "title": "My order", "createdAt": "2026-12-23T09:00:00Z" }`. You make up the title, for example from the first question.

A message in a history looks as it does in a question, with an `id` that you give it and that stays the same:

```json
[
  { "id": "m1", "type": "message", "role": "user", "content": "Where is my order?" },
  { "id": "m2", "type": "message", "role": "assistant", "content": "root = Col([Text(\"It arrives tomorrow.\")])" }
]
```

What to store:

- **The question:** the last message of `POST /chat`, once you accept it. Not when you refuse it, with a 429 for example.
- **The answer:** its complete text, unchanged. If it failed or the user stopped it, what there is so far.
- **Tool calls,** if you want them to be there after a reload: the `function_call` item and the `function_call_output` item, between the texts before and after them. The call's `arguments` may be left out. Give each an `id`, and keep their `title`, `summary` and `status`.
- **Reasoning,** if it should show again: a `reasoning` item before the call or the answer it led to.

```json
[
  { "id": "m1", "type": "message", "role": "user", "content": "Where is order 1042?" },
  { "id": "r1", "type": "reasoning", "summary": [{ "type": "summary_text", "text": "Order 1042. I look it up." }] },
  { "id": "c1", "type": "function_call", "call_id": "c1", "name": "find_order", "title": "Looking up your order" },
  { "id": "o1", "type": "function_call_output", "call_id": "c1", "output": "", "title": "Found your order", "summary": "Shipped yesterday" },
  { "id": "m2", "type": "message", "role": "assistant", "content": "root = Col([Text(\"It shipped yesterday.\")])" }
]
```

None of these additions comes back to you in `messages`, and neither is what a user typed or ticked inside an answer kept.

Two assistant messages in a row both show, one under the other: add one of your own, such as a confirmation after a form, and send [`changed`](#replies-from-people). Write it as OpenUI Lang like any answer, `root = Text("We have your number.")`, or make it a reply from a person, which may be plain text.

## Shared documents

An app can put one document beside the chat that the user and the model both edit. The app's `document.schema` says what it looks like. Each version has a number, `rev`: `{ "rev": 3, "data": { … } }`.

**With each question** comes `doc`, the document as the user sees it, with `rev` 0 before the first save. Show its `data` to the model as JSON at the start of the user's last message, for example `<doc>{"title":"Kyoto"}</doc>`, but do not store it with the message. Give the model this tool:

- Its name is `save_doc` and its arguments are the complete new document. `documentParameters({ schema })` from `@ticoag/open-intelligent-ui/server` returns their JSON Schema. For a backend in another language, keep the document's `schema` in a file of its own without React, and write it out with Node 22.18 or later:

  ```bash
  node --input-type=module -e 'import { documentParameters } from "@ticoag/open-intelligent-ui/server"; import { schema } from "./src/document.ts"; console.log(JSON.stringify(documentParameters({ schema })))' > save_doc.json
  ```

- Check the arguments against that schema. If they do not fit, tell the model what is wrong and let it try again.
- Save them as the next `rev`. If the user has saved a newer document since the question, tell the model so, with that document, and let it try again.
- Stream the call and its result. You can leave out the arguments. The result's `output` is the saved document as a JSON string:

```
data: {"type":"response.output_item.added","item":{"type":"function_call","id":"c1","call_id":"c1","name":"save_doc"}}

data: {"type":"response.function_call_arguments.done","item_id":"c1"}

data: {"type":"response.output_item.added","item":{"type":"function_call_output","id":"o1","call_id":"c1","output":"{\"rev\":4,\"data\":{\"title\":\"Kyoto\"}}"}}

```

`documentRules("a trip itinerary")`, in the app's prompt options, tells the model how to use the tool.

**The user's edits** go to two routes. Without them, documents stay in the browser.

| Request | Answer |
|---|---|
| `GET /threads/{id}/doc` | The document, or status 404 if there is none |
| `PUT /threads/{id}/doc` with `{ "data": { … }, "baseRev": 3 }` | If `baseRev` is the latest `rev` (0 when there is no document): save as `rev` 4 and answer with the document. If not: status 409 with the latest document. If there is none: 404. If `data` does not fit the schema: 400. |

`save_doc` saves to the same place. Compare and save in one transaction.

## Replies from people

A person can take over from the model, in Chatwoot for example. `GET /threads/{id}/events` is a stream of server-sent events that stays open while the chat shows the thread:

```
id: 42
data: {"id":"msg_42","content":"It is **on its way**.","format":"text","sender":{"name":"Mei","avatar":"https://example.com/mei.png"}}

event: status
data: {"handledBy":{"name":"Mei","avatar":"https://example.com/mei.png"}}

event: changed
data: {}

: ping

```

- **A reply** has the `id` that it also has in the thread's history; the chat shows each only once. `format` is `text` (Markdown, also when left out) or `openui`. `avatar` is optional.
- **`status`** says who has the conversation: `{"handledBy":{"name":"Mei","avatar":"…"}}` while a person does, `{"handledBy":null}` once none does. `avatar` is optional. The chat says "Mei has joined" above the conversation until it hears otherwise. It keeps only the last one, and forgets it when the thread is left, so **start every stream with the current status**, also after a reconnect.
- **`changed`** makes the chat load the history again. Send it when something other than a reply was stored in the thread, such as a question or an answer from another device. You need not leave out the device it came from: the chat waits for the end of an answer in progress and changes nothing that is already there. The document is not loaded again.
- **`: ping`** is a comment. Send one at least every 45 seconds: after a minute of silence the chat connects again.
- **When the connection is lost** the chat connects again and loads the history, which has what it missed. It also sends the last `id:` it saw in the `Last-Event-ID` header, if you would rather send those replies again. That `id:` is your own count and has nothing to do with the ids of messages.
- **When a chat opens a thread** it asks for the history and the events at the same time. Start each stream with the replies of the last few seconds, so that none falls in between.
- **To end it for good,** answer with 204 or a 4xx. A 401 gets you one more request with a new token; 408 and 429 only make the chat wait. You need not close a stream because its token has expired.
- **While a person has the conversation,** answer `POST /chat` with status 204, and pass the question on to them. The question stays in the chat, with no answer under it and nothing waiting for one.

In the history, a reply is an assistant message whose text says who sent it. `replyContent({ content, format, sender })` from `@ticoag/open-intelligent-ui/server` writes it. In another language, it is one line and then the content. Encode the values as in the query of an address, a space as `+` or `%20`; `avatar` may be missing:

```
]]>openui:content?sender=Mei&avatar=https%3A%2F%2Fexample.com%2Fmei.png&format=text
It is **on its way**.
```

The chat sends replies back to you in the same form in `messages`, so the model sees who said what.

## Signing in with a one-time code

Only for an app or a mini program that opens the chat in a WebView. The app's address for the chat is `https://chat.example.com/?thread=<id>&code=<code>`, with a code that your server made for this user, that works once and expires within a minute or so.

`POST /session` with `{ "code": "…" }` answers `{ "token": "…" }`. The token can be short-lived. Along with it, set an `HttpOnly` cookie that lasts longer and stands for the session, not for the token.

After a reload, or when a request gets a 401, the same request comes with `{}`: go by the cookie. Do so as well when the code has been used and the cookie is there, because a WebView may load the address it was given again. Otherwise answer 401: the user reads "Could not sign in."

The chat sends this request with cookies. If it is on another origin, also send `Access-Control-Allow-Credentials: true`, for `OPTIONS` too, and set the cookie with `SameSite=None; Secure`. Two ports of `localhost` count as one site, so while developing a plain cookie will do. Some WebViews block such cookies, so one origin for both is safer.

## Before you put it online

- Check the token on every route, and that the thread belongs to its user.
- Limit how often a user can ask, how long a conversation can get and how long an answer can be. Each question costs you money.
- Check permissions again when a tool runs. The model may have been talked into the call by a web page or by the user.
