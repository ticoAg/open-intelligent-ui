// Only provider-supplied display text. Never render signatures, encrypted
// reasoning blocks or arbitrary objects from the provider.
export function reasoningText(delta: unknown): string {
  if (!delta || typeof delta !== "object") return "";
  const fields = delta as Record<string, unknown>;
  for (const text of [fields.reasoning_content, fields.reasoning]) {
    if (typeof text === "string" && text) return text;
  }
  if (!Array.isArray(fields.reasoning_details)) return "";
  return fields.reasoning_details.map((part) => {
    if (part?.type === "reasoning.text" && typeof part.text === "string") return part.text;
    if (part?.type === "reasoning.summary" && typeof part.summary === "string") return part.summary;
    return "";
  }).join("");
}

export const reasoningDelta = "response.reasoning_text.delta";

// Our route sends one JSON object per SSE data line. Observe reasoning while
// forwarding the original bytes unchanged to OpenUI's Responses adapter.
export function observeReasoning(append: (text: string) => void) {
  const decoder = new TextDecoder();
  let pending = "";
  function readLine(line: string) {
    if (!line.startsWith("data:") || !line.includes("response.reasoning")) return;
    let event;
    try {
      event = JSON.parse(line.slice(5));
    } catch {
      return;
    }
    if ((event?.type === reasoningDelta || event?.type === "response.reasoning_summary_text.delta") &&
        typeof event.delta === "string" && event.delta) append(event.delta);
  }
  return new TransformStream<Uint8Array, Uint8Array>({
    transform(bytes, controller) {
      const lines = (pending + decoder.decode(bytes, { stream: true })).split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) readLine(line);
      controller.enqueue(bytes);
    },
    flush() {
      readLine(pending + decoder.decode());
    },
  });
}
