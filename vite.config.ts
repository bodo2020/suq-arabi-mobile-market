import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";
import { visualizer } from "rollup-plugin-visualizer";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
  },
  plugins: [
    react(),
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
