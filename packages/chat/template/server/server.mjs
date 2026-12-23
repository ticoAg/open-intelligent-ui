// The smallest backend: it adds the prompt and the key, and turns the model's
// stream into the events the chat reads. It also serves the built page.
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import OpenAI from "openai";

const { LLM_BASE_URL, LLM_API_KEY, LLM_MODEL, PORT = "8787" } = process.env;
if (!LLM_API_KEY || !LLM_MODEL) throw new Error("Set LLM_API_KEY and LLM_MODEL in .env");
const model = new OpenAI({ baseURL: LLM_BASE_URL, apiKey: LLM_API_KEY });
const instructions = readFileSync(new URL("./system-prompt.txt", import.meta.url), "utf8");

/** The conversation without tool calls, and never a system message from the browser. */
const conversation = (messages) =>
  messages
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map(({ role, content }) => ({ role, content: typeof content === "string" ? content : content.map((part) => part.text ?? "").join("") }));

async function answer(req, res) {
  // There is no sign-in here: check who asks, and limit how often, before you put this online.
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 1_000_000) return fail(res, 413, "The conversation is too long.");
  }
  const { messages } = JSON.parse(body);
  const stop = new AbortController();
  res.on("close", () => stop.abort()); // the user stopped the answer

  const stream = await model.chat.completions.create(
    { model: LLM_MODEL, stream: true, messages: [{ role: "system", content: instructions }, ...conversation(messages)] },
    { signal: stop.signal },
  );
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", "X-Accel-Buffering": "no" });
  const send = (event) => res.write(`data: ${JSON.stringify(event)}\n\n`);
  try {
    for await (const { choices } of stream) {
      const { content, reasoning_content, reasoning } = choices[0]?.delta ?? {};
      const thought = reasoning_content ?? reasoning;
      if (thought) send({ type: "response.reasoning_text.delta", delta: thought });
      if (content) send({ type: "response.output_text.delta", item_id: "answer", delta: content });
    }
  } catch (error) {
    if (!stop.signal.aborted) send({ type: "error", message: error.message });
  }
  res.end();
}

function fail(res, status, message) {
  res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify({ error: { message } }));
}

const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const dist = fileURLToPath(new URL("../dist", import.meta.url));

async function page(req, res) {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://localhost").pathname));
  const file = join(dist, path.endsWith("/") ? "index.html" : path);
  if (!file.startsWith(dist)) return fail(res, 404, "Not found");
  res.setHeader("Content-Type", types[extname(file)] ?? "application/octet-stream");
  res.end(await readFile(file));
}

createServer(async (req, res) => {
  try {
    if (req.url === "/api/chat" && req.method === "POST") await answer(req, res);
    else await page(req, res);
  } catch (error) {
    const missing = error.code === "ENOENT" || error.code === "EISDIR";
    if (!missing) console.error(error);
    if (res.headersSent) res.end();
    else if (missing) fail(res, 404, "Not found");
    else if (error instanceof OpenAI.APIError) fail(res, 502, `The model's service: ${error.message}`); // not its 401, which means "sign in again" to the chat
    else fail(res, 500, "Something went wrong.");
  }
}).listen(PORT, () => console.log(`http://localhost:${PORT}`));
