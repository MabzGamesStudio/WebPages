import { defineConfig } from "vite";
import { siteChrome } from "../../shared/viteSiteChrome.mjs";

// Cross-origin isolation is only needed if you later enable wasm threads
// (SharedArrayBuffer). Harmless for the single-threaded build.
export default defineConfig({
  plugins: [...siteChrome()],
  // pages/atomSim is served from a subpath of the repository site, so assets
  // must be referenced relative to the built page.
  base: "./",
  server: {
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
  },
  build: { target: "es2022" },
});
