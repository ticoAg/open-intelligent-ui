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
