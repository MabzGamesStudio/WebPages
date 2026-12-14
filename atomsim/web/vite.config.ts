import { defineConfig } from "vite";

// Cross-origin isolation is only needed if you later enable wasm threads
// (SharedArrayBuffer). Harmless for the single-threaded build.
export default defineConfig({
  server: {
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
  },
  build: { target: "es2022" },
});
