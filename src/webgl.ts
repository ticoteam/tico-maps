import { ticoGlobal } from "./state"

let cached: boolean | null = null

/**
 * Whether this browser can draw MapLibre 5+ maps (they need WebGL2). Checked once and cached;
 * the probe context is released right away so it doesn't count against the browser's WebGL limit.
 */
export function supportsWebGL2(): boolean {
  const testing = ticoGlobal().testing
  if (testing) return testing.webgl2
  if (cached == null) {
    try {
      if (typeof document === "undefined") return false
      const gl = document.createElement("canvas").getContext("webgl2")
      cached = !!gl
      gl?.getExtension("WEBGL_lose_context")?.loseContext()
    } catch {
      cached = false
    }
  }
  return cached
}
