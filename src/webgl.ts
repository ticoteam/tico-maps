import { ticoGlobal } from "./state"

let supported = false

/**
 * Whether this browser can draw MapLibre 5+ maps (they need WebGL2). A yes is cached, so a working
 * browser probes once; the probe context is released right away so it doesn't count against the
 * browser's WebGL limit. A no is not cached: it can be passing (every WebGL context in use), and
 * probing for a context that isn't there uses none, so a later map can still get one.
 */
export function supportsWebGL2(): boolean {
  const testing = ticoGlobal().testing
  if (testing) return testing.webgl2
  if (supported) return true
  try {
    if (typeof document === "undefined") return false
    const gl = document.createElement("canvas").getContext("webgl2")
    if (!gl) return false
    supported = true
    gl.getExtension("WEBGL_lose_context")?.loseContext()
  } catch {
    return false
  }
  return true
}
