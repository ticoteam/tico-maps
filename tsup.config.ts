import { defineConfig, type Options } from "tsup"

const shared: Options = {
  dts: true,
  sourcemap: false,
  target: "es2020",
  platform: "browser",
  treeshake: true,
  // The React entry imports the core by name, so both entries share one copy at runtime.
  external: ["@ticodev/maps", "maplibre-gl", "pmtiles", "react", "react/jsx-runtime"],
}

export default defineConfig([
  // MapLibre 6 is ESM-only, so the core and React entries are ESM-only too.
  { ...shared, entry: { index: "src/index.ts" }, format: ["esm"] },
  {
    ...shared,
    entry: { react: "src/react.tsx" },
    format: ["esm"],
    // scripts/postbuild.mjs adds "use client" (bundling would drop a source directive).
  },
  // The test fakes import nothing, so Jest (CommonJS) can require them too.
  {
    ...shared,
    entry: { testing: "src/testing.ts" },
    format: ["esm", "cjs"],
  },
])
