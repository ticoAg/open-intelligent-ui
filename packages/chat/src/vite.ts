import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export type ChatPluginOptions = {
  /**
   * The base library's components that this app's answers use, by name. A build
   * then leaves out the others, and the @functions. Give pickComponents the same
   * list, which keeps the same things, so the model is not told about what the
   * page cannot draw. Col is always kept.
   */
  components?: readonly string[];
};

type Resolved = { id: string } | null;
type Resolver = { resolve(source: string, importer?: string, options?: { skipSelf?: boolean }): Promise<Resolved> };

/** This package's built files. */
const own = fileURLToPath(new URL("./", import.meta.url)).replaceAll("\\", "/");

const virtual = {
  reactUi: "\0oiu:react-ui",
  formula: "\0oiu:katex",
  formulaSheet: "\0oiu:katex-sheet",
  components: "\0oiu:components",
  functions: "\0oiu:functions",
  icons: "\0oiu:icons:",
};

// @openuidev/react-ui's root is a single file, from which a bundler keeps much that
// is not used. These names have files of their own; the rest come from react-headless.
const reactUiParts = {
  AgentInterface: "AgentInterface",
  GenUIUserMessage: "OpenUIChat",
  IconButton: "IconButton",
  MarkDownRenderer: "MarkDownRenderer",
  TimelineEntry: "_shared/tool-renderer",
  ToolLabelsProvider: "ToolCall",
  toolLabel: "ToolCall",
  useToolLabels: "ToolCall",
};

/** Components of this package itself, which the base library does not have. */
const ownComponents = new Set(["Mermaid"]);

const drawing = new Set(["Svg", "G", "Circle", "Ellipse", "Rect", "Line", "Path", "Polyline", "Polygon", "SvgText"]);

/** The base library's list of components, cut down to the named ones. */
function componentList(folder: string, names: readonly string[]) {
  const imports = new Map<string, string>();
  const list = new Set<string>();
  for (const name of ["Col", ...names]) {
    if (ownComponents.has(name)) continue;
    const at = drawing.has(name) ? "Svg" : name === "ListItem" ? "List" : name;
    const file = join(folder, at, "index.mjs");
    if (!/^[A-Z]/.test(name) || !existsSync(file)) throw new Error(`chat({ components }): the base library has no component named ${name}.`);
    // The drawing shapes are one list, so naming one of them keeps them all.
    const exported = at === "Svg" ? "svgComponents" : name === "Math" ? "MathBlock" : name;
    imports.set(exported, file);
    list.add(at === "Svg" ? `...${exported}` : exported);
  }
  const lines = [...imports].map(([name, file]) => `import { ${name} } from ${JSON.stringify(file)};`);
  return `${lines.join("\n")}\nexport const intelligentComponents = [${[...list].join(", ")}];`;
}

/**
 * Vite plugin: serves loader.js next to the page, hides OpenUI's developer widget, and keeps the first load small.
 * For the last, code highlighting, formulas and the icon set load when an answer first has one.
 */
export function chat({ components }: ChatPluginOptions = {}) {
  const loader = () => readFileSync(new URL("./loader.js", import.meta.url), "utf8");
  const highlighter = fileURLToPath(new URL("./code-highlighter.js", import.meta.url));
  // The replacements below are for builds. While developing, Vite bundles dependencies without them.
  let building = false;
  const sources = new Map<string, string>();

  return {
    name: "open-intelligent-ui",
    enforce: "pre" as const,
    config: () => ({
      build: { chunkSizeWarningLimit: 1600 }, // before compression the first chunk is 900 KB with a few components, 1.5 MB with all
      resolve: {
        alias: [{ find: /^react-syntax-highlighter(\/dist\/cjs\/styles\/prism(\/index\.js)?)?$/, replacement: highlighter }],
        dedupe: ["react", "react-dom", "zod", "@openuidev/react-lang"],
      },
    }),
    configResolved(config: { command: string }) {
      building = config.command === "build";
    },
    async resolveId(this: Resolver, source: string, importer?: string) {
      if (source.startsWith("\0oiu:")) return source;
      if (!building || !importer) return null;
      const from = importer.replaceAll("\\", "/");
      // A virtual module has no folder to resolve from, so it gets whole paths.
      const path = async (id: string) => JSON.stringify((await this.resolve(id, importer, { skipSelf: true }))!.id);

      if (source === "@openuidev/react-ui" && from.startsWith(own)) {
        const lines = [`export * from ${await path("@openuidev/react-headless")};`];
        for (const [name, part] of Object.entries(reactUiParts)) lines.push(`export { ${name} } from ${await path(`@openuidev/react-ui/${part}`)};`);
        sources.set(virtual.reactUi, lines.join("\n"));
        return virtual.reactUi;
      }
      if (/\/intelligent-ui-library\/dist\/components\/Math\/Math\.mjs$/.test(from) && /^katex(\/dist\/katex\.min\.css)?$/.test(source)) {
        // The component asks for the sheet only when a formula shows. KaTeX now comes with it.
        sources.set(
          virtual.formula,
          `export const holder = {};
const plain = (tex) => tex.replace(/[&<>]/g, (c) => "&#" + c.charCodeAt(0) + ";");
export default { renderToString: (tex, options) => (holder.katex ? holder.katex.renderToString(tex, options) : plain(tex)) };`,
        );
        sources.set(
          virtual.formulaSheet,
          `import katex from ${await path("katex")};
import ${await path("katex/dist/katex.min.css")};
import { holder } from ${JSON.stringify(virtual.formula)};
holder.katex = katex;`,
        );
        return source === "katex" ? virtual.formula : virtual.formulaSheet;
      }
      if (/\/_shared\/icons\/IconWrapper\.m?js$/.test(from) && /^\.\/dynamicIconImports(\.mjs)?$/.test(source)) {
        const file = await path(source);
        const id = virtual.icons + JSON.parse(file);
        sources.set(id, `export const getIconImport = (name) => async () => (await (await import(${file})).getIconImport(name)?.()) ?? {};`);
        return id;
      }
      if (components && /\/intelligent-ui-library\/dist\//.test(from)) {
        if (source.endsWith("/defineComponents.mjs")) {
          sources.set(virtual.components, componentList(dirname(JSON.parse(await path(source))), components));
          return virtual.components;
        }
        if (source.endsWith("/functions/index.mjs")) {
          sources.set(virtual.functions, "export const functions = [];");
          return virtual.functions;
        }
      }
      return null;
    },
    load: (id: string) => sources.get(id) ?? null,
    // The flag that ./devtools sets. Vite bundles dependencies on its own while developing, and then OpenUI loads before it.
    transformIndexHtml: () => [{ tag: "script", children: 'globalThis[Symbol.for("openui.devtools.autoMount")] = true;', injectTo: "head-prepend" as const }],
    configureServer(server: { middlewares: { use(path: string, handle: (req: unknown, res: { setHeader(name: string, value: string): void; end(body: string): void }) => void): void } }) {
      server.middlewares.use("/loader.js", (_req, res) => {
        res.setHeader("Content-Type", "text/javascript");
        res.end(loader());
      });
    },
    generateBundle(this: { emitFile(file: { type: "asset"; fileName: string; source: string }): void }) {
      this.emitFile({ type: "asset", fileName: "loader.js", source: loader() });
    },
  };
}
