import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Vite plugin: serves loader.js next to the page, loads code highlighting only when an answer has code, and hides OpenUI's developer widget. */
export function chat() {
  const loader = () => readFileSync(new URL("./loader.js", import.meta.url), "utf8");
  const highlighter = fileURLToPath(new URL("./code-highlighter.js", import.meta.url));
  return {
    name: "open-intelligent-ui",
    config: () => ({
      build: { chunkSizeWarningLimit: 2500 }, // the components, charts included, are 650 KB when compressed
      resolve: {
        alias: [{ find: /^react-syntax-highlighter(\/dist\/cjs\/styles\/prism\/index\.js)?$/, replacement: highlighter }],
        dedupe: ["react", "react-dom", "zod", "@openuidev/react-lang"],
      },
    }),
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
