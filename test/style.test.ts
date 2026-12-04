import { afterEach, describe, expect, it, vi } from "vitest"
import { TICO_MAPS_DEFAULT_URL, resolveTheme, ticoMapStyleUrl } from "../src/style"
import { stubColorScheme } from "./helpers"

afterEach(() => vi.unstubAllGlobals())

describe("ticoMapStyleUrl", () => {
  it("defaults to the public host", () => {
    expect(TICO_MAPS_DEFAULT_URL).toBe("https://maps.tico.dev")
    expect(ticoMapStyleUrl("dark")).toBe("https://maps.tico.dev/styles/dark.json")
    expect(ticoMapStyleUrl("light")).toBe("https://maps.tico.dev/styles/light.json")
  })

  it("uses the same style layout on a custom host, trimmed of whitespace and trailing slashes", () => {
    expect(ticoMapStyleUrl("dark", " https://tiles.example.com/maps// ")).toBe(
      "https://tiles.example.com/maps/styles/dark.json",
    )
  })

  it("loads from this site's root for a root-relative base URL", () => {
    expect(ticoMapStyleUrl("dark", "/")).toBe("/styles/dark.json")
    expect(ticoMapStyleUrl("light", " // ")).toBe("/styles/light.json")
    expect(ticoMapStyleUrl("dark", "/maps/")).toBe("/maps/styles/dark.json")
  })

  it("falls back to the default host for a blank base URL", () => {
    expect(ticoMapStyleUrl("light", "   ")).toBe("https://maps.tico.dev/styles/light.json")
    expect(ticoMapStyleUrl("light", "")).toBe("https://maps.tico.dev/styles/light.json")
  })

  it("resolves auto from prefers-color-scheme", () => {
    const scheme = stubColorScheme(true)
    expect(ticoMapStyleUrl("auto")).toBe("https://maps.tico.dev/styles/dark.json")
    scheme.set(false)
    expect(ticoMapStyleUrl()).toBe("https://maps.tico.dev/styles/light.json")
  })

  it("treats auto as light where matchMedia is missing", () => {
    vi.stubGlobal("matchMedia", undefined)
    expect(resolveTheme("auto")).toBe("light")
  })
})
