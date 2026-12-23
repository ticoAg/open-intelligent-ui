import { z } from "zod/v4";
import type { DocContent } from "./shared-doc";

/** The JSON Schema of save_doc's arguments, which are the document itself. */
export function docParameters({ schema }: DocContent): Record<string, unknown> {
  const { $schema: _, ...parameters } = z.toJSONSchema(schema, { io: "input" });
  return parameters;
}
