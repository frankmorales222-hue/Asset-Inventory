import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  root: "web",
  publicDir: "../public",
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
    rollupOptions: { input: { main: resolve("web/index.html"), users: resolve("web/users.html") } },
  },
  server: { port: 5173, proxy: { "/api": "http://localhost:5180" } },
});
