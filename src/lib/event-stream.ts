const QUIET_MS = 15_000;

/** Relays Responses events as server-sent events; the page parses them with openAIResponsesAdapter(). */
export function eventStream(events: AsyncIterable<unknown>): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let quiet: ReturnType<typeof setInterval> | undefined;
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const write = (text: string) => controller.enqueue(encoder.encode(text));
      const send = (event: unknown) => write(`data: ${JSON.stringify(event)}\n\n`);
      // A model may think for minutes without a word, and proxies close a connection that is
      // silent for one. A comment, which every reader skips, keeps it open.
      quiet = setInterval(() => write(":\n\n"), QUIET_MS);
      try {
        for await (const event of events) {
          // response.created, .in_progress and .completed each repeat the whole system prompt
          // (about 58 KB) and the account's safety_identifier; the page needs neither.
          const response = (event as { response?: Record<string, unknown> }).response;
          if (response) {
            delete response.instructions;
            delete response.safety_identifier;
          }
          send(event);
          // The browser adapter ignores response.incomplete (the output cap was hit), so say so.
          if ((event as { type?: string }).type === "response.incomplete") send({ type: "error", message: "The answer was cut off. Try a shorter request." });
        }
      } catch (err) {
        send({ type: "error", message: err instanceof Error ? err.message : String(err) });
      } finally {
        clearInterval(quiet);
        controller.close();
      }
    },
    cancel: () => clearInterval(quiet), // the user stopped the answer
  });
}
