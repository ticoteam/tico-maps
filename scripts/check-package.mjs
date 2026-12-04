// Checks the built package as a consumer sees it: run after `npm run build`.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"

const require = createRequire(import.meta.url)
/** Type-checks a consumer project; errors inside other packages' own .d.ts files are theirs, not ours. */
function tsc(project) {
  let out = ""
  try {
    execFileSync(process.execPath, [require.resolve("typescript/bin/tsc"), "-p", project], { encoding: "utf8" })
  } catch (err) {
    out = `${err.stdout ?? ""}${err.stderr ?? ""}`
  }
  const ours = out.split("\n").filter((line) => /error TS/.test(line) && !line.startsWith("node_modules/"))
  assert.deepEqual(ours, [], `${project}:\n${ours.join("\n")}`)
}

// Server-side imports (SSR) must not touch the DOM or WebGL.
const core = await import("@ticodev/maps")
assert.equal(core.ticoMapStyleUrl("dark"), "https://maps.tico.dev/styles/dark.json")
assert.equal(typeof core.createTicoMap, "function")
const react = await import("@ticodev/maps/react")
assert.equal(typeof react.TicoMap, "function")
const testingEsm = await import("@ticodev/maps/testing")
const testingCjs = require("@ticodev/maps/testing")
assert.equal(typeof testingEsm.mockTicoMaps, "function")
assert.equal(typeof testingCjs.mockTicoMaps, "function")

// Next.js App Router needs the client boundary on the React entry.
assert.ok((await readFile("dist/react.js", "utf8")).startsWith('"use client";'), "react.js lacks \"use client\"")
// The React entry shares the core instead of bundling a second copy.
assert.match(await readFile("dist/react.js", "utf8"), /from ['"]@ticodev\/maps['"]/)

tsc("test-consumer/tsconfig.bundler.json")
tsc("test-consumer/tsconfig.node16.json")
tsc("test-consumer/tsconfig.cjs.json")
console.log("package check: ESM + SSR imports, CJS testing, use client, types (bundler, node16, cjs) OK")
