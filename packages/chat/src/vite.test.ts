import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { liveComponents } from "../../../src/lib/components/live";
import { chat, type ChatPluginOptions } from "./vite";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
/** Where the plugin takes this package's built files to be: beside vite.ts. */
const own = at("./");
const base = dirname(createRequire(import.meta.url).resolve("@openuidev/intelligent-ui-library"));

/** The plugin in a build, with every import found where a test can see it. */
function building(options?: ChatPluginOptions) {
  const plugin = chat(options);
  plugin.configResolved({ command: "build" });
  const context = { resolve: async (source: string, importer?: string) => ({ id: source.startsWith(".") ? join(dirname(importer!), source) : `/node_modules/${source}` }) };
  return {
    async load(source: string, importer: string) {
      const id = await plugin.resolveId.call(context, source, importer);
      return id === null ? null : plugin.load(id);
    },
  };
}

/** Every value that the chat's sources take from @openuidev/react-ui. */
function reactUiNames() {
  const folders = [at("../../../src/lib"), at("./")];
  const files = folders.flatMap((folder) => readdirSync(folder, { recursive: true, encoding: "utf8" }).map((file) => join(folder, file)));
  const names = new Set<string>();
  for (const file of files.filter((file) => /\.tsx?$/.test(file) && !file.includes(".test."))) {
    for (const [, list] of readFileSync(file, "utf8").matchAll(/(?:import|export) \{([^}]*)\} from "@openuidev\/react-ui";/g)) {
      for (const name of list!.split(",").map((name) => name.trim())) if (name && !name.startsWith("type ")) names.add(name);
    }
  }
  return [...names];
}

describe("the vite plugin's smaller first load", () => {
  it("has a file for each name the chat takes from react-ui", async () => {
    const code = await building().load("@openuidev/react-ui", join(own, "index.js"));
    const headless = await import("@openuidev/react-headless");
    const names = reactUiNames();
    expect(names).toContain("AgentInterface");
    // The site's own build takes them from react-ui.mjs instead.
    for (const parts of [code!, readFileSync(at("../../../src/lib/react-ui.mjs"), "utf8")]) {
      expect(names.filter((name) => !(name in headless) && !new RegExp(`\\b${name}\\b`).test(parts))).toEqual([]);
    }
  });

  it("leaves an app's own imports of react-ui alone", async () => {
    expect(await building().load("@openuidev/react-ui", "/shop/src/card.tsx")).toBeNull();
  });

  it("keeps only the named components, and no @functions", async () => {
    const plugin = building({ components: ["Text", "Math", "ListItem", "Circle", "Rect"] });
    const list = await plugin.load("./defineComponents.mjs", join(base, "lib/library.mjs"));
    expect(list).toContain("export const intelligentComponents = [Col, Text, MathBlock, ListItem, ...svgComponents];");
    expect(list).toContain(`import { ListItem } from ${JSON.stringify(join(base, "lib/List/index.mjs"))};`);
    expect(await plugin.load("./functions/index.mjs", join(base, "lib/library.mjs"))).toBe("export const functions = [];");
  });

  it("takes the names of the package's own components", async () => {
    const list = await building({ components: ["Text", ...liveComponents.add.map(({ name }) => name)] }).load("./defineComponents.mjs", join(base, "lib/library.mjs"));
    expect(list).toContain("export const intelligentComponents = [Col, Text];");
  });

  it("leaves a library that loads without the components that were cut", async () => {
    vi.resetModules();
    vi.doMock("@openuidev/intelligent-ui-library", async (original) => {
      const { library, ...rest } = await original<typeof import("@openuidev/intelligent-ui-library")>();
      const { createLibrary } = await import("@openuidev/react-lang");
      const { Col, Text } = library.components;
      return { ...rest, library: createLibrary({ root: "Col", components: [Col!, Text!] }) };
    });
    try {
      const { library } = await import("./library");
      expect(Object.keys(library.components).sort()).toEqual(["Col", "Mermaid", "Text"]);
    } finally {
      vi.doUnmock("@openuidev/intelligent-ui-library");
      vi.resetModules();
    }
  }, 60_000); // loads the library a second time, which is slow on the deployment's server

  it("says when a name is not a component", async () => {
    const plugin = building({ components: ["Txet"] });
    await expect(plugin.load("./defineComponents.mjs", join(base, "lib/library.mjs"))).rejects.toThrow("no component named Txet");
  });

  it("changes nothing while developing", async () => {
    const plugin = chat({ components: ["Text"] });
    plugin.configResolved({ command: "serve" });
    expect(await plugin.resolveId.call({ resolve: async () => null }, "@openuidev/react-ui", join(own, "index.js"))).toBeNull();
  });
});
