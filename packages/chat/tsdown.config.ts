import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "tsdown";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const read = (path: string) => readFileSync(at(`../../src/lib/${path}`), "utf8");

/** dist/styles.css and media.css take the place of the CSS that the components import. */
const noCss = {
  name: "no-css",
  resolveId: { order: "pre" as const, handler: (id: string) => (id.endsWith(".css") ? { id: "\0css", external: false } : null) },
  load: (id: string) => (id === "\0css" ? { code: "", moduleSideEffects: false } : null),
};

// For apps on Next.js: these files run in the browser. server and vite do not.
const isClient = (file: string) => !/^(server|vite|devtools|reply-content)\b/.test(file);

export default defineConfig({
  entry: {
    index: "src/index.ts",
    library: "src/library.ts",
    media: "src/media.ts",
    server: "src/server.ts",
    vite: "src/vite.ts",
    devtools: "../../src/lib/devtools.ts",
    "code-highlighter": "../../src/lib/code-highlighter.mjs",
  },
  platform: "neutral",
  target: "es2022",
  dts: true,
  outExtensions: () => ({ js: ".js", dts: ".d.ts" }),
  // The site's settings, which an app gives in defineApp instead.
  define: { "process.env.NEXT_PUBLIC_OPENUI_DEVTOOLS": "undefined" },
  banner: ({ fileName }) => (isClient(fileName) && fileName.endsWith(".js") ? '"use client";' : ""),
  // Only says that the bundler drops the sources' own "use client", which banner puts back.
  checks: { moduleLevelDirective: false },
  plugins: [noCss],
  onSuccess() {
    writeFileSync(at("dist/styles.css"), `@import "@openuidev/react-ui/styles/index.css";\n\n${read("components/theme.css")}\n${read("components/live.css")}\n${read("components/pressable.css")}\n${read("chat.css")}`);
    writeFileSync(at("dist/media.css"), `@import "maplibre-gl/dist/maplibre-gl.css";\n\n${read("components/components.css")}\n${read("components/map/map.css")}`);
    copyFileSync(at("../../public/loader.js"), at("dist/loader.js"));
    copyFileSync(at("../../LICENSE"), at("LICENSE"));
  },
});
