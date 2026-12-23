import type { NextConfig } from "next";
import { BASE_PATH } from "./src/lib/base-path";

// A static build has the pages and loader.js but no API routes: those are the only
// files not ending in .tsx, and a server elsewhere takes their place.
const isStatic = process.env.OAI_STATIC === "1";

const nextConfig: NextConfig = {
  output: isStatic ? "export" : process.env.OAI_STANDALONE === "1" ? "standalone" : undefined,
  ...(isStatic ? { pageExtensions: ["tsx"], trailingSlash: true } : {}),
  basePath: BASE_PATH || undefined,
  allowedDevOrigins: ["127.0.0.1"],
  devIndicators: false,
  turbopack: {
    resolveAlias: {
      "react-syntax-highlighter": "./src/lib/code-highlighter.mjs",
      "react-syntax-highlighter/dist/cjs/styles/prism/index.js": "./src/lib/code-highlighter.mjs",
    },
  },
  // With a base path, the deployment's own domain still opens the demo at its root.
  redirects: isStatic || !BASE_PATH ? undefined : async () => [{ source: "/", destination: BASE_PATH, basePath: false, permanent: false }],
};

export default nextConfig;
