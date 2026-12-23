import { defineFunction } from "@openuidev/react-lang";
import { z } from "zod/v4";

/** For the library of an app with a document: what a button in an answer changes it with. */
export const documentFunctions = [
  defineFunction({
    name: "With",
    description: 'Copy of an object with some fields changed, e.g. @Set($doc, @With($doc, {title: "New"}))',
    params: z.object({ object: z.any(), changes: z.any() }),
    returns: z.any(),
    fn: ({ object, changes }) => ({ ...object, ...changes }),
  }),
];
