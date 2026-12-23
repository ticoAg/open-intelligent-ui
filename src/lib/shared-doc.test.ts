import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod/v4";
import { createDocSession, DocConflict, readSaved, restDocs, type DocStore, type SharedDoc } from "./shared-doc";

const content = { schema: z.object({ n: z.number() }), initial: { n: 0 } };

/** A server that refuses a save over an old version. */
function server(doc: SharedDoc | null = null) {
  const saves: number[] = [];
  const store: DocStore = {
    load: async () => doc,
    save: vi.fn(async (_id, data, baseRev) => {
      saves.push(baseRev);
      if ((doc?.rev ?? 0) !== baseRev) throw new DocConflict(doc!);
      return (doc = { rev: baseRev + 1, data });
    }),
  };
  return { store, saves, stored: () => doc, put: (next: SharedDoc) => { doc = next; } };
}
const open = async (store: DocStore) => {
  const session = createDocSession("t", content, store);
  await session.open();
  return session;
};
const quiet = () => vi.spyOn(console, "error").mockImplementation(() => {});
afterEach(() => vi.restoreAllMocks());

describe("shared document", () => {
  it("shows a change at once and saves it over the version seen", async () => {
    const { store, stored } = server({ rev: 4, data: { n: 1 } });
    const session = await open(store);
    expect(session.read()).toMatchObject({ rev: 4, data: { n: 1 } });
    expect(session.change({ n: 2 })).toBe(true);
    expect(session.read().data).toEqual({ n: 2 });
    await session.settled();
    expect(stored()).toEqual({ rev: 5, data: { n: 2 } });
    expect(session.read().rev).toBe(5);
  });

  it("saves one at a time and skips what is already out of date", async () => {
    const { store, saves, stored } = server();
    const session = await open(store);
    for (const n of [1, 2, 3, 4]) session.change({ n });
    await session.settled();
    expect(saves).toEqual([0, 1]);
    expect(stored()).toEqual({ rev: 2, data: { n: 4 } });
  });

  it("undoes and redoes, with the page's reply as part of the user's step", async () => {
    const session = await open(server().store);
    session.change({ n: 1 });
    session.change({ n: 2 });
    session.change({ n: 3 }, { follow: true });
    session.undo();
    expect(session.read()).toMatchObject({ data: { n: 1 }, canUndo: true, canRedo: true });
    session.redo();
    expect(session.read()).toMatchObject({ data: { n: 3 }, canRedo: false });
    session.undo();
    session.undo();
    expect(session.read()).toMatchObject({ data: { n: 0 }, canUndo: false });
    session.change({ n: 9 });
    expect(session.read().canRedo).toBe(false);
  });

  it("takes the newer version on a conflict and keeps the user's one undo away", async () => {
    const { store, put, stored } = server({ rev: 1, data: { n: 1 } });
    const session = await open(store);
    put({ rev: 2, data: { n: 50 } });
    session.change({ n: 2 });
    await session.settled();
    expect(session.read()).toMatchObject({ rev: 2, data: { n: 50 }, notice: "replaced" });
    session.undo();
    await session.settled();
    expect(stored()).toEqual({ rev: 3, data: { n: 2 } });
    expect(session.read().notice).toBeNull();
  });

  it("keeps a change it could not save, and saves it later", async () => {
    quiet();
    const { store, stored } = server();
    const save = store.save;
    store.save = async () => { throw new Error("offline"); };
    const session = await open(store);
    session.change({ n: 1 });
    await session.settled();
    expect(session.read()).toMatchObject({ data: { n: 1 }, notice: "unsaved" });
    store.save = save;
    session.retry();
    await session.settled();
    expect(stored()).toEqual({ rev: 1, data: { n: 1 } });
    expect(session.read().notice).toBeNull();
  });

  it("refuses content that does not fit the schema, from anyone", async () => {
    quiet();
    const { store, saves } = server({ rev: 3, data: { n: "broken" } });
    const session = await open(store);
    expect(session.read()).toMatchObject({ rev: 0, data: { n: 0 } });
    expect(session.change({ n: "x" })).toBe(false);
    session.adopt({ rev: 9, data: null });
    expect(session.read()).toMatchObject({ rev: 0, data: { n: 0 } });
    expect(saves).toEqual([]);
  });

  it("tries again after the document could not be loaded", async () => {
    quiet();
    const { store } = server({ rev: 2, data: { n: 7 } });
    const load = store.load;
    store.load = async () => { throw new Error("offline"); };
    const session = await open(store);
    store.load = load;
    await session.open();
    expect(session.read().data).toEqual({ n: 7 });
  });
});

describe("the model's version", () => {
  it("replaces the document, once, and can be undone", async () => {
    const { store, put, stored } = server({ rev: 1, data: { n: 1 } });
    const session = await open(store);
    put({ rev: 2, data: { n: 2 } }); // the backend's tool saved it
    session.adopt({ rev: 2, data: { n: 2 } });
    session.adopt({ rev: 1, data: { n: 1 } }); // late
    expect(session.read()).toMatchObject({ rev: 2, data: { n: 2 }, notice: null, canUndo: true });
    session.undo();
    await session.settled();
    expect(stored()).toEqual({ rev: 3, data: { n: 1 } });
  });

  it("says so when it lands on a change still being saved", async () => {
    const { store, put } = server({ rev: 1, data: { n: 1 } });
    const session = await open(store);
    session.change({ n: 5 });
    put({ rev: 3, data: { n: 2 } });
    session.adopt({ rev: 3, data: { n: 2 } });
    await session.settled();
    expect(session.read()).toMatchObject({ rev: 3, data: { n: 2 }, notice: "replaced" });
    session.undo();
    expect(session.read().data).toEqual({ n: 5 });
  });

  it("is kept by a store the backend does not write to, over changes made meanwhile", async () => {
    const { store } = server();
    const keep = vi.fn();
    const session = await open({ ...store, keep });
    session.adopt({ rev: 1, data: { n: 1 } });
    expect(keep).toHaveBeenLastCalledWith("t", { rev: 1, data: { n: 1 } });
    expect(session.read().notice).toBeNull();

    // The model answers about rev 1 while the user goes on to rev 3.
    store.save = async (_id, data, baseRev) => ({ rev: baseRev + 1, data });
    const again = await open({ load: async () => ({ rev: 3, data: { n: 3 } }), save: store.save, keep });
    again.adopt({ rev: 2, data: { n: 20 } });
    expect(keep).toHaveBeenLastCalledWith("t", { rev: 4, data: { n: 20 } });
    expect(again.read()).toMatchObject({ rev: 4, notice: "replaced", canUndo: true });
  });

  it("reads only a document out of a tool result", () => {
    expect(readSaved('{"rev":2,"data":{"n":1}}')).toEqual({ rev: 2, data: { n: 1 } });
    for (const text of ["Error: Not saved.", "null", '{"rev":"2","data":1}', '{"rev":-1,"data":1}', '{"rev":1}']) expect(readSaved(text)).toBeNull();
  });
});

describe("documents behind a server", () => {
  it("speaks GET and PUT, with 404 for none and 409 for a conflict", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    const docs = restDocs({ baseUrl: "/threads", fetch });
    fetch.mockResolvedValueOnce(new Response(null, { status: 404 }));
    expect(await docs.load("a/b")).toBeNull();
    expect(fetch.mock.lastCall![0]).toBe("/threads/a%2Fb/doc");

    fetch.mockResolvedValueOnce(Response.json({ rev: 2, data: 1 }));
    expect(await docs.save("t", 1, 1)).toEqual({ rev: 2, data: 1 });
    expect(JSON.parse(fetch.mock.lastCall![1]!.body as string)).toEqual({ data: 1, baseRev: 1 });

    fetch.mockResolvedValueOnce(Response.json({ rev: 5, data: 9 }, { status: 409 }));
    await expect(docs.save("t", 1, 2)).rejects.toMatchObject({ latest: { rev: 5, data: 9 } });
    fetch.mockResolvedValueOnce(new Response("", { status: 500 }));
    await expect(docs.load("t")).rejects.toThrow("500");
  });
});
