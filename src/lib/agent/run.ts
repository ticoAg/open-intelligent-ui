import type { ChatCompletionChunk, ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { createMinMaxFixer } from "../answer-fixes";
import { reasoningDelta, reasoningText } from "../reasoning";

// The agent behind the chat: the model may call tools, see their results and
// call more, then it writes the answer. It knows nothing about OpenUI's
// components or the page. Everything leaves as Responses events, which the
// chat already reads: reasoning, tool calls with results, and the answer.

export type AgentTool = {
  name: string;
  description: string;
  /** JSON Schema of the arguments. */
  parameters: Record<string, unknown>;
  /** content goes to the model; display, if shorter, is what the chat shows and saves. */
  run(args: Record<string, unknown>, signal: AbortSignal): Promise<{ content: string; display?: string }>;
};

export type Agent = {
  messages: ChatCompletionMessageParam[];
  tools: AgentTool[];
  signal: AbortSignal;
  /** Asks the model. With mayUseTools false it has to answer. */
  ask(messages: ChatCompletionMessageParam[], mayUseTools: boolean): Promise<AsyncIterable<ChatCompletionChunk>>;
};

const MAX_TOOL_ROUNDS = 3;
const MAX_CALLS_PER_ROUND = 4;

// With tool_choice "none" alone, a model that was planning another call may
// return nothing at all; told to answer, it does.
const ANSWER_NOW =
  "No more tool calls are possible. Write the complete final answer now from what you have, in the format you were given and in the user's language. Say plainly which of the requested facts you could not find.";

type Result = { content: string; display?: string; failed?: boolean };
type Call = { id: string; name: string; arguments: string };

/** Relays one reply of the model and returns what the next request needs of it. */
async function* relayReply(stream: AsyncIterable<ChatCompletionChunk>, id: string) {
  yield { type: "response.output_item.added", item: { id, type: "message", role: "assistant", content: [], status: "in_progress" }, output_index: 0 };
  let text = "";
  let reasoningContent = "";
  let cutOff = false;
  const calls: Call[] = [];
  const fixer = createMinMaxFixer();
  function* answer(delta: string) {
    if (!delta) return;
    text += delta;
    yield { type: "response.output_text.delta", item_id: id, output_index: 0, content_index: 0, delta };
  }
  for await (const chunk of stream) {
    const part = chunk.choices?.[0]?.delta;
    cutOff ||= chunk.choices?.[0]?.finish_reason === "length";
    const reasoning = reasoningText(part);
    if (reasoning) yield { type: reasoningDelta, item_id: id, delta: reasoning };
    const raw = (part as { reasoning_content?: unknown } | undefined)?.reasoning_content;
    if (typeof raw === "string") reasoningContent += raw;
    if (part?.content) yield* answer(fixer.push(part.content));
    for (const piece of part?.tool_calls ?? []) {
      // Our own ids: some providers reuse theirs in later turns, and the chat pairs results by id.
      const call = (calls[piece.index ?? 0] ??= { id: `${id}_call_${piece.index ?? 0}`, name: "", arguments: "" });
      call.name += piece.function?.name ?? "";
      call.arguments += piece.function?.arguments ?? "";
    }
  }
  yield* answer(fixer.end());
  yield { type: "response.output_text.done", item_id: id, output_index: 0, content_index: 0, text };
  return { text, reasoningContent, cutOff, calls: calls.filter(Boolean) };
}

async function runCall(call: Call, index: number, { tools, signal }: Agent): Promise<Result> {
  const tool = tools.find((t) => t.name === call.name);
  if (!tool) return { content: `Error: there is no tool named ${call.name}.`, failed: true };
  if (index >= MAX_CALLS_PER_ROUND) return { content: `Error: not run. Make at most ${MAX_CALLS_PER_ROUND} calls at a time.`, failed: true };
  try {
    const args: unknown = JSON.parse(call.arguments || "{}");
    if (!args || typeof args !== "object" || Array.isArray(args)) throw new Error("the arguments must be a JSON object");
    return await tool.run(args as Record<string, unknown>, signal);
  } catch (err) {
    signal.throwIfAborted(); // the user stopped the answer
    console.error(`${call.name} failed:`, err);
    // The model can try another way or answer without it.
    return { content: `Error: ${err instanceof Error ? err.message : String(err)}`, failed: true };
  }
}

/**
 * Relays `reply`, the model's first reply, runs the tools it calls and asks
 * again until it answers. Without an agent the first reply is the answer.
 */
export async function* runAgent(reply: AsyncIterable<ChatCompletionChunk>, agent?: Agent) {
  const run = `msg_${crypto.randomUUID()}`;
  const messages = [...(agent?.messages ?? [])];
  let mustAnswer = !agent;
  let ending = "response.completed";
  for (let round = 0; ; round++) {
    const { text, reasoningContent, cutOff, calls } = yield* relayReply(reply, `${run}_${round}`);
    if (agent && !mustAnswer && calls.length) {
      messages.push({
        role: "assistant",
        content: text || null,
        tool_calls: calls.map((call) => ({ id: call.id, type: "function", function: { name: call.name, arguments: call.arguments || "{}" } })),
        // DeepSeek documents that it wants the reasoning that led to the calls back.
        ...(reasoningContent ? { reasoning_content: reasoningContent } : {}),
      } as ChatCompletionMessageParam);
      for (const call of calls) {
        yield { type: "response.output_item.added", item: { id: call.id, type: "function_call", call_id: call.id, name: call.name } };
        yield { type: "response.function_call_arguments.delta", item_id: call.id, delta: call.arguments || "{}" };
        yield { type: "response.function_call_arguments.done", item_id: call.id };
      }
      const results = await Promise.all(calls.map((call, i) => runCall(call, i, agent)));
      for (const [i, { content, display = content, failed }] of results.entries()) {
        const { id } = calls[i]!;
        messages.push({ role: "tool", tool_call_id: id, content });
        // The chat's adapter reads a failure only from an mcp_call item.
        yield failed
          ? { type: "response.output_item.done", item: { id, type: "mcp_call", output: display, error: display } }
          : { type: "response.output_item.added", item: { id: `${id}_output`, type: "function_call_output", call_id: id, output: display } };
      }
      mustAnswer = round + 1 >= MAX_TOOL_ROUNDS;
    } else if (text.trim()) {
      if (cutOff) ending = "response.incomplete";
      break;
    } else if (!agent || mustAnswer) {
      throw new Error("The model returned an empty answer. Try again.");
    } else {
      mustAnswer = true;
      if (reasoningContent) yield { type: reasoningDelta, item_id: run, delta: "\n\n" }; // no call separates it from the next
    }
    if (mustAnswer) messages.push({ role: "user", content: ANSWER_NOW });
    reply = await agent.ask(messages, !mustAnswer);
  }
  yield { type: ending };
}
