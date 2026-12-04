// Finishes dist/ after tsup: the stylesheet (plus a declaration so strict TypeScript accepts
// `import "@ticodev/maps/styles.css"`) and the Next.js client boundary on the React entry.
import { copyFile, readFile, writeFile } from "node:fs/promises"

await copyFile("src/styles.css", "dist/styles.css")
await writeFile("dist/styles.css.d.ts", "export {}\n")
const react = await readFile("dist/react.js", "utf8")
if (!react.startsWith('"use client"')) await writeFile("dist/react.js", `"use client";\n${react}`)
