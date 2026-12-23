import { z } from "zod/v4";
import { readDoc, SAVE_DOC, type DocContent, type SharedDoc } from "../shared-doc";
import type { AgentTool } from "./run";

// save_doc for this example backend, which keeps nothing: the browser sends the
// document with each question and saves the one that comes back. A backend with
// its own store loads it by threadId instead, and saves it in run().

/** The tool's arguments, which are the document itself. */
export function docParameters({ schema }: DocContent): Record<string, unknown> {
  const { $schema: _, ...parameters } = z.toJSONSchema(schema, { io: "input" });
  return parameters;
}

/** The document a request brought, or the app's initial one. */
export function docIn(sent: unknown, { schema, initial }: DocContent): SharedDoc {
  const doc = readDoc(sent);
  const checked = schema.safeParse(doc?.data);
  return doc && checked.success ? { rev: doc.rev, data: checked.data } : { rev: 0, data: initial };
}

export function createDocTool(content: DocContent, doc: SharedDoc): AgentTool {
  let { rev } = doc;
  return {
    name: SAVE_DOC,
    description: "Replaces the shared document beside the chat. The arguments are the complete new document.",
    parameters: docParameters(content),
    async run(args) {
      const { success, data, error } = content.schema.safeParse(args);
      if (!success) throw new Error(`Not saved. ${error.issues.map((i) => `${i.path.join(".") || "document"}: ${i.message}`).join("; ")}`);
      rev += 1;
      return { content: "Saved. The user sees it now.", display: JSON.stringify({ rev, data } satisfies SharedDoc) };
    },
  };
}

/** The user's message with the document as they see it now. */
export const withDoc = (text: string, { data }: SharedDoc) => `<shared_document>\n${JSON.stringify(data)}\n</shared_document>\n\n${text}`;
