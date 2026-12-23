import type { z } from "zod/v4";

// One document per conversation that the user, the model and the page's own
// controls all change. This file keeps them in step; it knows neither what is
// in the document nor how it looks (see chat-doc.tsx for the chat's side).

/** The model's tool that replaces the document. Its result is the saved SharedDoc as JSON. */
export const SAVE_DOC = "save_doc";

/** rev counts the saves: 0 is the app's initial content, which nobody has saved. */
export type SharedDoc<T = unknown> = { rev: number; data: T };

export interface DocStore {
  load(threadId: string): Promise<SharedDoc | null>;
  /** Saves over baseRev. Rejects with DocConflict if someone else has saved since. */
  save(threadId: string, data: unknown, baseRev: number): Promise<SharedDoc>;
  /** Only for a store that save_doc does not write to: takes the document the answer brought. */
  keep?(threadId: string, doc: SharedDoc): void;
}

export class DocConflict extends Error {
  constructor(readonly latest: SharedDoc) {
    super("The document has changed since.");
  }
}

export type DocContent<T = unknown> = { schema: z.ZodType<T>; initial: T };
export type DocState<T = unknown> = SharedDoc<T> & { canUndo: boolean; canRedo: boolean; notice: "replaced" | "unsaved" | null };

const MAX_STEPS = 100;
export const sameData = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

export function createDocSession<T>(threadId: string, { schema, initial }: DocContent<T>, store: DocStore) {
  let state: DocState<T> = { rev: 0, data: initial, canUndo: false, canRedo: false, notice: null };
  let undoable: T[] = [];
  let redoable: T[] = [];
  let unsaved = false;
  let saving: Promise<void> | undefined;
  let opening: Promise<void> | undefined;
  const listeners = new Set<() => void>();

  function update(next: Partial<DocState<T>>) {
    state = { ...state, ...next, canUndo: undoable.length > 0, canRedo: redoable.length > 0 };
    for (const notify of listeners) notify();
  }

  function valid(data: unknown): T | undefined {
    const result = schema.safeParse(data);
    if (!result.success) console.error("Not a valid shared document:", result.error.issues);
    return result.data;
  }

  /** Someone else's version. The user's own stays one undo away. */
  function replace(rev: number, data: T, notice: DocState["notice"]) {
    if (!sameData(state.data, data)) {
      undoable = [...undoable, state.data].slice(-MAX_STEPS);
      redoable = [];
    } else notice = null;
    unsaved = false;
    update({ rev, data, notice });
  }

  // One save at a time, always of the latest content.
  async function saveAll() {
    while (unsaved) {
      unsaved = false;
      try {
        const { rev } = await store.save(threadId, state.data, state.rev);
        if (rev > state.rev) update({ rev, notice: state.notice === "unsaved" ? null : state.notice });
      } catch (err) {
        if (err instanceof DocConflict) {
          const data = valid(err.latest.data);
          if (data !== undefined && err.latest.rev > state.rev) replace(err.latest.rev, data, "replaced");
        } else {
          console.error("Could not save the shared document:", err);
          unsaved = true;
          update({ notice: "unsaved" });
          break;
        }
      }
    }
    saving = undefined;
  }

  function put(data: T) {
    unsaved = true;
    update({ data, notice: state.notice === "unsaved" ? "unsaved" : null });
    saving ??= saveAll();
  }

  const session = {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    read: () => state,
    /** Loads the document once; after a failure the next call tries again. */
    open(): Promise<void> {
      return (opening ??= store.load(threadId).then(
        (doc) => {
          const data = doc && doc.rev > state.rev ? valid(doc.data) : undefined;
          if (data !== undefined) update({ rev: doc!.rev, data });
        },
        (err) => {
          console.error("Could not load the shared document:", err);
          opening = undefined;
        },
      ));
    },
    /** When what the user did so far is saved, so that the model reads it too. */
    async settled(): Promise<void> {
      await session.open();
      await saving;
    },
    /**
     * A change by the user, shown at once and then saved; false if it does not fit the schema.
     * follow marks one the page made in reply to it (the engine's move): both are one step to undo.
     */
    change(next: unknown, { follow = false } = {}): boolean {
      const data = valid(next);
      if (data === undefined) return false;
      if (sameData(data, state.data)) return true;
      if (!follow) undoable = [...undoable, state.data].slice(-MAX_STEPS);
      redoable = [];
      put(data);
      return true;
    },
    undo() {
      const data = undoable.pop();
      if (data === undefined) return;
      redoable.push(state.data);
      put(data);
    },
    redo() {
      const data = redoable.pop();
      if (data === undefined) return;
      undoable.push(state.data);
      put(data);
    },
    retry() {
      if (unsaved) saving ??= saveAll();
    },
    /** The model's version, as save_doc returned it. */
    adopt(doc: SharedDoc) {
      const data = valid(doc.data);
      if (data === undefined) return;
      const changing = unsaved || !!saving;
      if (store.keep) {
        // Here this page is the authority: the model may have worked from an earlier rev.
        const rev = Math.max(state.rev + 1, doc.rev);
        const missed = doc.rev !== state.rev + 1;
        replace(rev, data, missed || changing ? "replaced" : null);
        store.keep(threadId, { rev, data });
      } else if (doc.rev > state.rev) replace(doc.rev, data, changing ? "replaced" : null);
    },
  };
  return session;
}

export type DocSession<T = unknown> = ReturnType<typeof createDocSession<T>>;

/** A SharedDoc from outside, or null if it is not one. */
export function readDoc(value: unknown): SharedDoc | null {
  const { rev, data } = (value && typeof value === "object" ? value : {}) as Partial<SharedDoc>;
  return Number.isInteger(rev) && rev! >= 0 && data !== undefined ? { rev: rev!, data } : null;
}

/** The same, from save_doc's result. A failed call's result is a message, not a document. */
export function readSaved(text: string): SharedDoc | null {
  try {
    return readDoc(JSON.parse(text));
  } catch {
    return null;
  }
}

/**
 * Documents behind GET and PUT {baseUrl}/{threadId}/doc. PUT sends { data, baseRev };
 * the answer is the SharedDoc saved, or status 409 with the latest one.
 */
export function restDocs({ baseUrl, headers, fetch: send = (...args) => fetch(...args) }: { baseUrl: string; headers?: Record<string, string>; fetch?: typeof fetch }): DocStore {
  const url = (threadId: string) => `${baseUrl}/${encodeURIComponent(threadId)}/doc`;
  const docOf = async (response: Response) => {
    const doc = readDoc(await response.json());
    if (!doc) throw new Error("The server did not answer with a document.");
    return doc;
  };
  return {
    async load(threadId) {
      const response = await send(url(threadId), { headers });
      if (response.status === 404 || response.status === 204) return null;
      if (!response.ok) throw new Error(`Loading the document failed: ${response.status}`);
      return docOf(response);
    },
    async save(threadId, data, baseRev) {
      const response = await send(url(threadId), {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({ data, baseRev }),
      });
      if (response.status === 409) throw new DocConflict(await docOf(response));
      if (!response.ok) throw new Error(`Saving the document failed: ${response.status}`);
      return docOf(response);
    },
  };
}
