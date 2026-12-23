import { hasAllowedOrigin } from "@/lib/same-origin";
import { createDocTool, docIn, withDoc } from "./agent/doc-tool";
import { runAgent, type AgentTool } from "./agent/run";
import { createWebTools, webInstructions, webSearchEnabled } from "./agent/web-tools";
import type { DocContent, SharedDoc } from "./shared-doc";
import { generateSystemPrompt, type LibrarySpec } from "@openuidev/lang-core";
import type { PromptOptions } from "@openuidev/react-lang";
import OpenAI from "openai";
import type { ReasoningEffort } from "openai/resources/shared";
import type { ChatCompletionCreateParamsStreaming, ChatCompletionMessageParam } from "openai/resources/chat/completions";
import type { ResponseInputItem } from "openai/resources/responses/responses";

// Two ways to reach a model, chosen by environment variables:
//
// OpenUI Cloud (default, THESYS_API_KEY): the Responses API on OpenUI Gateway.
// cloud: true sends this library's spec, so Gateway builds the prompt and
// validates and corrects the OpenUI Lang it streams back.
//
// Direct (LLM_BASE_URL, or the Ollama shortcuts): any OpenAI-compatible Chat
// Completions endpoint, such as OpenRouter, Ollama or LM Studio. The full
// OpenUI 1.0 prompt is built here from the same spec and prompt options, and
// the model's text is relayed as Responses events, so the browser stream is
// the same for both. Gateway's correction is not there; only the mistake that
// answer-fixes.ts describes is corrected.
//
// On the direct path the main chat can also search the web (agent/). Neither gets
// an image search tool: SearchImage finds its own photo for its query.
//
// An app with a shared document needs the model to call save_doc, which runs here,
// so on Cloud it also goes through Chat Completions, which Gateway serves too.

// Low effort answers about five times sooner with the same quality of UI;
// LLM_REASONING_EFFORT=default sends no effort at all (the model's own default).
const effortSetting = process.env.LLM_REASONING_EFFORT ?? "low";
const effort = effortSetting === "default" || effortSetting === "" ? undefined : (effortSetting as ReasoningEffort);

const useOllama = process.env.MODEL_PROVIDER === "ollama" || !!process.env.OLLAMA_MODEL;
const direct = process.env.LLM_BASE_URL
  ? { name: "LLM", baseURL: process.env.LLM_BASE_URL, apiKey: process.env.LLM_API_KEY, model: process.env.LLM_MODEL }
  : useOllama
    ? { name: "Ollama", baseURL: process.env.OLLAMA_BASE_URL ?? "http://localhost:11434/v1", apiKey: "ollama", model: process.env.OLLAMA_MODEL ?? "qwen3.8:27b" }
    : null;

const MAX_ITEMS = 60;
const MAX_BODY_BYTES = 1_000_000;
const MAX_OUTPUT_TOKENS = 16_000;

// The browser sends the whole conversation each turn. Keep only user and
// assistant text: earlier tool calls already ran on the backend, and
// trusted instructions never come from the browser. The chat has no
// attachments, so image and file parts are dropped rather than sent on.
function toInput(messages: unknown): ResponseInputItem[] | null {
  if (!Array.isArray(messages)) return null;
  const items = messages.flatMap((item): ResponseInputItem[] => {
    if (!item || typeof item !== "object") return [];
    const { role, content } = item as { role?: unknown; content?: unknown };
    if (role !== "user" && role !== "assistant") return [];
    if (typeof content !== "string" && !Array.isArray(content)) return [];
    const text = typeof content === "string" ? content : content.map((part) => (typeof part?.text === "string" ? part.text : "")).join("");
    // A step that only called tools has no text; its calls are not part of the history.
    return text ? [{ role, content: text } as ResponseInputItem] : [];
  });
  return items.length ? items.slice(-MAX_ITEMS) : null;
}

/**
 * The chat's thread ID, sent as the Gateway session ID so the thread's turns show
 * as one session in the console. Thread IDs are UUIDs; anything that is not 1 to 256
 * visible ASCII characters is dropped, because a header can't carry it (the SDK throws
 * on non-ASCII and trims spaces).
 */
function sessionIdOf(threadId: unknown): string | null {
  return typeof threadId === "string" && /^[\x21-\x7e]{1,256}$/.test(threadId) ? threadId : null;
}

/** The conversation as Chat Completions messages (text only). */
function toChatMessages(input: ResponseInputItem[]): ChatCompletionMessageParam[] {
  return input.map((item) => {
    const { role, content } = item as { role: "user" | "assistant"; content: unknown };
    const text = typeof content === "string" ? content : Array.isArray(content) ? content.map((p) => (p as { text?: string }).text ?? "").join("") : "";
    return { role, content: text };
  });
}

type CloudEvents = AsyncIterable<{ type: string; message?: string; response?: { error?: { message?: string } | null } }>;

const refusesSummary = (message: unknown) => typeof message === "string" && /reasoning|summary/i.test(message);

/**
 * Asks for a reasoning summary, which the chat shows while the model thinks. Not every
 * model or account may have one; a refusal, as an HTTP error or as the stream's first
 * event after the lifecycle ones, is answered by asking again without it.
 */
export async function withReasoningSummary(ask: (summary: boolean) => Promise<CloudEvents>): Promise<CloudEvents> {
  let events: CloudEvents;
  try {
    events = await ask(true);
  } catch (err) {
    const { status, message } = err as { status?: number; message?: string };
    if (status !== 400 || !refusesSummary(message)) throw err;
    return ask(false);
  }
  return (async function* () {
    let started = false;
    for await (const event of events) {
      const failed = event.type === "error" || event.type === "response.failed";
      if (failed && !started && refusesSummary(event.message ?? event.response?.error?.message)) {
        yield* await ask(false);
        return;
      }
      started ||= !failed && !/^response\.(created|queued|in_progress)$/.test(event.type);
      yield event;
    }
  })();
}

/** Answers through Chat Completions, with these tools. Rejects if the first request does. */
async function answerDirectly(api: OpenAI, model: string, instructions: string, conversation: ChatCompletionMessageParam[], tools: AgentTool[], signal: AbortSignal) {
  const messages: ChatCompletionMessageParam[] = [{ role: "system", content: instructions }, ...conversation];
  const ask = (history: ChatCompletionMessageParam[], mayUseTools: boolean) =>
    api.chat.completions.create(
      {
        model,
        messages: history,
        stream: true,
        // OpenRouter reads reasoning.effort; OpenAI-style servers read reasoning_effort.
        ...(effort ? { reasoning_effort: effort, reasoning: { effort } } : {}),
        ...(tools.length
          ? {
              tools: tools.map(({ name, description, parameters }) => ({ type: "function", function: { name, description, parameters } })),
              ...(mayUseTools ? {} : { tool_choice: "none" }),
            }
          : {}),
      } as ChatCompletionCreateParamsStreaming,
      { signal },
    );
  return runAgent(await ask(messages, true), tools.length ? { messages, tools, signal, ask } : undefined);
}

/** The latest question with the shared document in front of it. */
function askAbout(conversation: ChatCompletionMessageParam[], doc: SharedDoc): ChatCompletionMessageParam[] {
  const last = conversation.findLastIndex((m) => m.role === "user");
  return conversation.map((m, i) => (i === last ? { role: "user", content: withDoc(m.content as string, doc) } : m));
}

/** A POST handler that answers with the given library spec and prompt options. */
export function createChatHandler(librarySpec: LibrarySpec, promptOptions: PromptOptions, { webSearch = false, document }: { webSearch?: boolean; document?: DocContent } = {}) {
  const backend = direct
    ? {
        kind: "direct" as const,
        name: direct.name,
        model: direct.model ?? "",
        instructions: generateSystemPrompt({ library: librarySpec, promptOptions }),
        connect: () => new OpenAI({ apiKey: direct.apiKey ?? "none", baseURL: direct.baseURL }),
        missingConfig: direct.model ? undefined : "LLM_MODEL is not set. Set it to the model id your LLM_BASE_URL serves.",
      }
    : {
        kind: "cloud" as const,
        name: "OpenUI Gateway",
        model: process.env.THESYS_MODEL ?? "openai/gpt-6.1-sol",
        instructions: generateSystemPrompt({
          cloud: true,
          library: librarySpec,
          promptOptions: { examples: promptOptions.examples, additionalRules: promptOptions.additionalRules },
        }),
        connect: () => new OpenAI({ apiKey: process.env.THESYS_API_KEY, baseURL: process.env.THESYS_BASE_URL ?? "https://api.thesys.dev/v1/embed" }),
        missingConfig: process.env.THESYS_API_KEY
          ? undefined
          : "THESYS_API_KEY is not set. Add it to .env, or set LLM_BASE_URL, LLM_API_KEY and LLM_MODEL to use any OpenAI-compatible API.",
      };

  // Created on first request so the app builds without any keys set.
  let client: OpenAI | undefined;

  return async function POST(req: Request) {
    // No sign-in, so only the app's own pages may spend the Gateway key (see same-origin.ts).
    if (!hasAllowedOrigin(req)) return Response.json({ error: { message: "Not allowed." } }, { status: 403 });
    if (!req.headers.get("content-type")?.includes("application/json")) {
      return Response.json({ error: { message: "expected application/json" } }, { status: 415 });
    }
    const raw = await req.text();
    if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) {
      return Response.json({ error: { message: "request body too large" } }, { status: 413 });
    }
    let input: ResponseInputItem[] | null;
    let sessionId: string | null = null;
    let doc: SharedDoc | null = null;
    try {
      const body = JSON.parse(raw) as { messages?: unknown; threadId?: unknown; doc?: unknown };
      input = toInput(body.messages);
      doc = document ? docIn(body.doc, document) : null;
      sessionId = sessionIdOf(body.threadId);
    } catch {
      input = null;
    }
    if (!input) return Response.json({ error: { message: "messages must be a non-empty array" } }, { status: 400 });

    if (backend.missingConfig) return Response.json({ error: { message: backend.missingConfig } }, { status: 500 });

    let events: AsyncIterable<unknown>;
    try {
      const api = (client ??= backend.connect());
      let conversation = toChatMessages(input);
      const searches = webSearch && backend.kind === "direct" && webSearchEnabled();
      const tools: AgentTool[] = searches ? createWebTools(conversation.filter((m) => m.role === "user").map((m) => m.content).join("\n")) : [];
      if (document && doc) {
        tools.push(createDocTool(document, doc));
        conversation = askAbout(conversation, doc);
      }
      events =
        backend.kind === "cloud" && !document
          ? await withReasoningSummary((summary) =>
              api.responses.create(
                {
                  model: backend.model,
                  instructions: backend.instructions,
                  input,
                  store: false,
                  // The longest answers (a game in HtmlView) are about 2,500 tokens; this only stops runaways.
                  max_output_tokens: MAX_OUTPUT_TOKENS,
                  ...(effort || summary ? { reasoning: { ...(effort ? { effort } : {}), ...(summary ? { summary: "auto" as const } : {}) } } : {}),
                  stream: true,
                },
                {
                  signal: req.signal, // propagate browser aborts
                  // store is false, so without this header each turn would be its own session.
                  ...(sessionId ? { headers: { "x-thesys-session-id": sessionId } } : {}),
                },
              ),
            )
          : await answerDirectly(api, backend.model, backend.instructions + (searches ? webInstructions(new Date()) : ""), conversation, tools, req.signal);
    } catch (err) {
      // Surface upstream failures (bad key, unknown model, server not running) as an HTTP error.
      const e = err as { status?: number; message?: string };
      console.error(err);
      return Response.json({ error: { message: `${backend.name}: ${e.message ?? "upstream error"}` } }, { status: e.status ?? 502 });
    }

    // Relay the Responses events as SSE; the client parses them with openAIResponsesAdapter().
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          for await (const event of events) {
            // response.created, .in_progress and .completed each repeat the whole system prompt
            // (about 58 KB) and the account's safety_identifier; the page needs neither.
            const response = (event as { response?: Record<string, unknown> }).response;
            if (response) {
              delete response.instructions;
              delete response.safety_identifier;
            }
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
            // The browser adapter ignores response.incomplete (the output cap was hit), so say so.
            if ((event as { type?: string }).type === "response.incomplete") {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "error", message: "The answer was cut off. Try a shorter request." })}\n\n`));
            }
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "error", message })}\n\n`));
        } finally {
          controller.close();
        }
      },
    });

    return new Response(body, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no", // nginx would otherwise collect events and pass them on in lumps
      },
    });
  }
}
