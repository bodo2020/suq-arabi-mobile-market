import { defineConfig } from "vite";
import { createRequire } from "module";
import path from "path";
import { componentTagger } from "lovable-tagger";
import { visualizer } from "rollup-plugin-visualizer";

// TEST ONLY (home-test build): Cloudflare's build machine could not load @swc/core's native file, so fall back to
// the Babel plugin there and print why. Dropped before merge.
async function reactPlugin() {
  try {
    createRequire(import.meta.url)("@swc/core");
    const swc = await import("@vitejs/plugin-react-swc");
    return swc.default();
  } catch (e) {
    console.warn("[home-test] @swc/core did not load, building with @vitejs/plugin-react instead:", (e as { cause?: unknown })?.cause ?? e);
    const babel = await import("@vitejs/plugin-react");
    return babel.default();
  }
}

// https://vitejs.dev/config/
export default defineConfig(async ({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
  },
  plugins: [
    await reactPlugin(),
    mode === 'development' &&
    componentTagger(),
    // `ANALYZE=1 npm run build` writes dist/stats.html: what makes each file big.
    process.env.ANALYZE && visualizer({ filename: "dist/stats.html", gzipSize: true, template: "treemap" }),
    process.env.ANALYZE && visualizer({ filename: "dist/stats.json", template: "raw-data" }),
  ].filter(Boolean),
  // Older Android phones keep the WebView they shipped with when Google Play updates are off. Vite's default
  // (Chrome 87) leaves newer syntax that such WebViews cannot read, so the app opens blank there. Chrome 64 is the
  // floor: dynamic import (63) and the \p{...} Unicode classes the Arabic search uses (64).
  build: {
    target: ["es2018", "chrome64", "safari12"],
    cssTarget: ["chrome64", "safari12"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
