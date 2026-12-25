import type { NextConfig } from "next";
import { BASE_PATH } from "./src/lib/base-path";

// A static build has the pages and loader.js but no API routes: those are the only
// files not ending in .tsx, and a server elsewhere takes their place.
const isStatic = process.env.OAI_STATIC === "1";

// The deployment builds on its small server. Its workflow checks the types in a step of
// its own, since here that would run while the bundler still holds its memory.
const isDeployment = process.env.OAI_STANDALONE === "1";

const nextConfig: NextConfig = {
  output: isStatic ? "export" : isDeployment ? "standalone" : undefined,
  ...(isStatic ? { pageExtensions: ["tsx"], trailingSlash: true } : {}),
  basePath: BASE_PATH || undefined,
  allowedDevOrigins: ["127.0.0.1"],
  devIndicators: false,
  ...(isDeployment ? { typescript: { ignoreBuildErrors: true }, experimental: { cpus: 1 } } : {}),
  turbopack: {
    resolveAlias: {
      mermaid: { browser: "mermaid", default: "./src/lib/no-mermaid.mjs" },
      "react-syntax-highlighter": "./src/lib/code-highlighter.mjs",
      "react-syntax-highlighter/dist/cjs/styles/prism/index.js": "./src/lib/code-highlighter.mjs",
    },
  },
  // With a base path, the deployment's own domain still opens the demo at its root.
  redirects: isStatic || !BASE_PATH ? undefined : async () => [{ source: "/", destination: BASE_PATH, basePath: false, permanent: false }],
};

export default nextConfig;
