import type { NextConfig } from "next";
import { BASE_PATH } from "./src/lib/base-path";

// A static build has the pages and loader.js but no API routes: those are the only
// files not ending in .tsx, and a server elsewhere takes their place.
const isStatic = process.env.OAI_STATIC === "1";

// The deployment builds on its small server, so it saves memory: its workflow checks the
// types in a step of its own, and the bundler keeps no cache, as every build starts afresh.
const isDeployment = process.env.OAI_STANDALONE === "1";

const browserOnly = (path: string) => ({ [path]: { browser: path, default: "./src/lib/browser-only.mjs" } });

const nextConfig: NextConfig = {
  output: isStatic ? "export" : isDeployment ? "standalone" : undefined,
  ...(isStatic ? { pageExtensions: ["tsx"], trailingSlash: true } : {}),
  basePath: BASE_PATH || undefined,
  allowedDevOrigins: ["127.0.0.1"],
  devIndicators: false,
  // The deployment's workflow sets the effort, and the build writes it into the server.
  ...(isDeployment && process.env.LLM_REASONING_EFFORT ? { env: { LLM_REASONING_EFFORT: process.env.LLM_REASONING_EFFORT } } : {}),
  ...(isDeployment ? { typescript: { ignoreBuildErrors: true }, experimental: { cpus: 1, turbopackFileSystemCacheForBuild: false } } : {}),
  turbopack: {
    resolveAlias: {
      ...browserOnly("mermaid"),
      ...browserOnly("lucide-react/dynamic.mjs"),
      ...browserOnly("lucide-react/dynamicIconImports.mjs"),
      "@openuidev/react-ui": "./src/lib/react-ui.mjs",
      "react-syntax-highlighter": "./src/lib/code-highlighter.mjs",
      "react-syntax-highlighter/dist/cjs/styles/prism": "./src/lib/code-highlighter.mjs",
      "react-syntax-highlighter/dist/cjs/styles/prism/index.js": "./src/lib/code-highlighter.mjs",
    },
  },
  // With a base path, the deployment's own domain still opens the demo at its root.
  redirects: isStatic || !BASE_PATH ? undefined : async () => [{ source: "/", destination: BASE_PATH, basePath: false, permanent: false }],
};

export default nextConfig;
