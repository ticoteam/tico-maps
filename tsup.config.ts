import { copyFile } from "node:fs/promises"
import { defineConfig } from "tsup"

export default defineConfig({
  entry: { index: "src/index.ts", react: "src/react.tsx", testing: "src/testing.ts" },
  format: ["esm", "cjs"],
  dts: true,
  clean: true,
  sourcemap: false,
  target: "es2020",
  platform: "browser",
  treeshake: true,
  // The React entry imports the core by name, so both entries share one copy at runtime.
  external: ["@tico/maps", "maplibre-gl", "pmtiles", "react", "react/jsx-runtime"],
  async onSuccess() {
    await copyFile("src/styles.css", "dist/styles.css")
  },
})
