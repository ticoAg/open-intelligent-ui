import { chat } from "@ticoag/open-intelligent-ui/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), chat()],
  server: { proxy: { "/api": "http://localhost:8787" } },
});
