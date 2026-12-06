import { defineConfig } from "vite";

// Builds a single ES module that Home Assistant loads as a dashboard resource.
export default defineConfig({
  build: {
    lib: {
      entry: "src/index.ts",
      formats: ["es"],
      fileName: () => "ha-home-cards.js",
    },
    outDir: "dist",
    target: "es2021",
    minify: true,
    sourcemap: false,
  },
});
