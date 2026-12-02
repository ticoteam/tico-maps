import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { StyleSpecification } from "maplibre-gl"
import { carryOverlays, createTicoMap } from "../src/create"
import { mockTicoMaps, type FakeMap, type TicoMapsMock } from "../src/testing"
import { setSize, stubColorScheme } from "./helpers"

let maps: TicoMapsMock
let el: HTMLDivElement

beforeEach(() => {
  maps = mockTicoMaps()
  el = document.createElement("div")
  document.body.append(el)
})

afterEach(() => {
  maps.restore()
  el.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const fake = (tico: { map: unknown }) => tico.map as unknown as FakeMap

describe("createTicoMap", () => {
  it("creates a map on the theme's style with quiet defaults", () => {
    const tico = createTicoMap({ container: el, theme: "dark", center: [-122.42, 37.77], zoom: 12 })
    const map = fake(tico)
    expect(map.style).toBe("https://maps.tico.dev/styles/dark.json")
    expect(map.options).toMatchObject({
      center: [-122.42, 37.77],
      zoom: 12,
      dragRotate: false,
      touchPitch: false,
      attributionControl: { compact: true },
    })
    expect(el.classList.contains("tico-map")).toBe(true)
    expect(el.getAttribute("data-tico-theme")).toBe("dark")
    expect(tico.ok).toBe(true)
    expect(tico.resolvedTheme).toBe("dark")
    tico.destroy()
  })

  it("accepts an element id and a custom host", () => {
    el.id = "where"
    const tico = createTicoMap({ container: "where", theme: "light", baseUrl: "https://mirror.example/" })
    expect(fake(tico).style).toBe("https://mirror.example/styles/light.json")
    expect(() => createTicoMap({ container: "missing" })).toThrow(/no element/)
    tico.destroy()
  })

  it("folds the compact credit on creation (class and <details open>)", () => {
    const tico = createTicoMap({ container: el, theme: "light" })
    const attrib = el.querySelector(".maplibregl-ctrl-attrib")!
    attrib.classList.add("maplibregl-compact-show")
    attrib.setAttribute("open", "")
    return new Promise<void>((resolve) =>
      setTimeout(() => {
        expect(attrib.classList.contains("maplibregl-compact-show")).toBe(false)
        expect(attrib.hasAttribute("open")).toBe(false)
        tico.destroy()
        resolve()
      }, 0),
    )
  })

  it("adds zoom buttons only on request, and allows rotation only on request", () => {
    const plain = createTicoMap({ container: el, theme: "light" })
    expect(fake(plain).controls).toHaveLength(0)
    plain.destroy()
    const nav = createTicoMap({ container: el, theme: "light", navigation: "bottom-left", rotation: true })
    expect(fake(nav).controls[0]?.position).toBe("bottom-left")
    expect(fake(nav).options.dragRotate).toBe(true)
    nav.destroy()
  })

  describe("setTheme", () => {
    it("swaps the style and keeps app layers through transformStyle", async () => {
      const tico = createTicoMap({ container: el, theme: "light" })
      const map = fake(tico)
      await maps.settle()
      const setStyle = vi.spyOn(map, "setStyle")
      tico.setTheme("dark")
      expect(setStyle).toHaveBeenCalledWith(
        "https://maps.tico.dev/styles/dark.json",
        expect.objectContaining({ diff: false, transformStyle: expect.any(Function) }),
      )
      expect(tico.theme).toBe("dark")
      expect(el.getAttribute("data-tico-theme")).toBe("dark")
      tico.setTheme("dark")
      expect(setStyle).toHaveBeenCalledTimes(1)
      tico.destroy()
    })

    it("auto follows prefers-color-scheme live until an explicit theme is set", async () => {
      const scheme = stubColorScheme(false)
      const tico = createTicoMap({ container: el })
      const map = fake(tico)
      expect(tico.theme).toBe("auto")
      expect(map.style).toBe("https://maps.tico.dev/styles/light.json")
      await maps.settle()
      scheme.set(true)
      expect(map.style).toBe("https://maps.tico.dev/styles/dark.json")
      expect(tico.resolvedTheme).toBe("dark")
      tico.setTheme("light")
      await maps.settle()
      scheme.set(false)
      scheme.set(true)
      expect(map.style).toBe("https://maps.tico.dev/styles/light.json")
      tico.destroy()
      expect(scheme.listenerCount()).toBe(0)
    })

    it("whenStyleReady waits for the swapped style", async () => {
      const tico = createTicoMap({ container: el, theme: "light" })
      await maps.settle()
      const now = vi.fn()
      tico.whenStyleReady(now)
      expect(now).toHaveBeenCalledTimes(1)
      tico.setTheme("dark")
      const later = vi.fn()
      const cancelled = vi.fn()
      tico.whenStyleReady(later)
      tico.whenStyleReady(cancelled)()
      expect(later).not.toHaveBeenCalled()
      await maps.settle()
      expect(later).toHaveBeenCalledTimes(1)
      expect(cancelled).not.toHaveBeenCalled()
      tico.destroy()
    })
  })

  describe("theme swaps keep the app's overlays", () => {
    it("carries app sources and layers into the new style, in place", async () => {
      const tico = createTicoMap({ container: el, theme: "light" })
      const map = fake(tico)
      await maps.settle()
      map.addSource("rings", { type: "geojson", data: { type: "FeatureCollection", features: [] } })
      map.addLayer({ id: "rings-under", type: "line", source: "rings" }, "background")
      map.addLayer({ id: "rings", type: "line", source: "rings" })
      tico.setTheme("dark")
      await maps.settle()
      expect(Object.keys(map.sources)).toEqual(["protomaps", "rings"])
      expect(map.layers.map((l) => l.id)).toEqual(["rings-under", "background", "rings"])
      tico.setTheme("light")
      await maps.settle()
      expect(map.layers.map((l) => l.id)).toEqual(["rings-under", "background", "rings"])
      tico.destroy()
    })

    it("runs the app's own transformStyle on every style, before carrying overlays", async () => {
      const userTransform = vi.fn((_prev: unknown, next: StyleSpecification) => ({ ...next, glyphs: "https://fonts.example/{fontstack}/{range}.pbf" }))
      const tico = createTicoMap({ container: el, theme: "light", transformStyle: userTransform })
      await maps.settle()
      tico.setTheme("dark")
      await maps.settle()
      expect(userTransform).toHaveBeenCalledTimes(2)
      tico.destroy()
    })

    it("coalesces theme changes made while a style loads, then loads the newest one", async () => {
      const tico = createTicoMap({ container: el, theme: "light" })
      const map = fake(tico)
      tico.setTheme("dark")
      tico.setTheme("light")
      tico.setTheme("dark")
      expect(map.styles).toHaveLength(1)
      await maps.settle()
      expect(map.styles).toEqual(["https://maps.tico.dev/styles/light.json", "https://maps.tico.dev/styles/dark.json"])
      expect(map.isStyleLoaded()).toBe(true)
      tico.setTheme("light")
      tico.setTheme("dark")
      await maps.settle()
      // light was already loading when dark was chosen: it finishes, then dark loads.
      expect(map.styles.slice(2)).toEqual(["https://maps.tico.dev/styles/light.json", "https://maps.tico.dev/styles/dark.json"])
      expect(map.isStyleLoaded()).toBe(true)
      tico.destroy()
    })

    it("when a style the user moved on from fails, loads their latest choice instead of failing", async () => {
      const onError = vi.fn()
      const tico = createTicoMap({ container: el, theme: "light", onError })
      const map = fake(tico)
      await maps.settle()
      tico.setTheme("dark")
      tico.setTheme("light")
      map.fire("error", { error: new Error("503 dark.json") })
      expect(tico.ok).toBe(true)
      expect(onError).toHaveBeenCalledTimes(1)
      expect(map.style).toBe("https://maps.tico.dev/styles/light.json")
      const ready = vi.fn()
      tico.whenStyleReady(ready)
      await maps.settle()
      expect(ready).toHaveBeenCalledTimes(1)
      // A failure of the style the user does want is still fatal.
      tico.setTheme("dark")
      map.fire("error", { error: new Error("503 dark.json") })
      expect(tico.ok).toBe(false)
    })

    it("a map.setStyle() the app calls itself makes whenStyleReady wait for it", async () => {
      const tico = createTicoMap({ container: el, theme: "light" })
      const map = fake(tico)
      await maps.settle()
      map.setStyle("https://example.com/custom.json")
      const ready = vi.fn()
      tico.whenStyleReady(ready)
      expect(ready).not.toHaveBeenCalled()
      await maps.settle()
      expect(ready).toHaveBeenCalledTimes(1)
      tico.destroy()
    })

    it("a fast swap during the first load still records the basemap", async () => {
      const tico = createTicoMap({ container: el, theme: "light" })
      const map = fake(tico)
      tico.setTheme("dark")
      tico.setTheme("light")
      await maps.settle()
      expect(map.style).toBe("https://maps.tico.dev/styles/light.json")
      map.fire("error", { error: new Error("archive"), sourceId: "protomaps" })
      expect(tico.ok).toBe(false)
    })
  })

  describe("whenStyleReady", () => {
    it("a waiter that destroys the map stops the waiters after it", async () => {
      const tico = createTicoMap({ container: el })
      const second = vi.fn()
      tico.whenStyleReady(() => tico.destroy())
      tico.whenStyleReady(second)
      await maps.settle()
      expect(second).not.toHaveBeenCalled()
    })

    it("one throwing waiter doesn't strand the others", async () => {
      const onError = vi.fn()
      const tico = createTicoMap({ container: el, onError })
      const later = vi.fn()
      tico.whenStyleReady(() => {
        throw new Error("app bug")
      })
      tico.whenStyleReady(later)
      await maps.settle()
      expect(later).toHaveBeenCalledTimes(1)
      expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "app bug" }))
      tico.destroy()
    })

    it("a waiter can cancel a later one", async () => {
      const tico = createTicoMap({ container: el })
      const later = vi.fn()
      let cancel = () => {}
      tico.whenStyleReady(() => cancel())
      cancel = tico.whenStyleReady(later)
      await maps.settle()
      expect(later).not.toHaveBeenCalled()
      tico.destroy()
    })

    it("never keeps a callback once the map is gone", async () => {
      const tico = createTicoMap({ container: el })
      tico.destroy()
      const late = vi.fn()
      tico.whenStyleReady(late)
      await maps.settle()
      expect(late).not.toHaveBeenCalled()
    })
  })

  it("leaves an expanded (compact: false) credit open", async () => {
    const tico = createTicoMap({ container: el, attributionControl: { compact: false } })
    const attrib = el.querySelector(".maplibregl-ctrl-attrib")!
    attrib.setAttribute("open", "")
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(attrib.hasAttribute("open")).toBe(true)
    tico.destroy()
  })

  it("drops undefined options so MapLibre keeps its defaults", () => {
    const tico = createTicoMap({ container: el, minZoom: undefined, maxZoom: 9 })
    expect("minZoom" in fake(tico).options).toBe(false)
    expect(fake(tico).options.maxZoom).toBe(9)
    tico.destroy()
  })

  describe("WebGL2 fallback", () => {
    it("shows a quiet panel, reports, and returns an inert instance", () => {
      maps.restore()
      maps = mockTicoMaps({ webgl2: false })
      const onError = vi.fn()
      const tico = createTicoMap({ container: el, theme: "dark", onError })
      expect(tico.map).toBeNull()
      expect(tico.ok).toBe(false)
      expect(maps.maps).toHaveLength(0)
      const panel = el.querySelector(".tico-map-fallback")!
      expect(panel.textContent).toBe("Map unavailable")
      expect(panel.getAttribute("role")).toBe("status")
      expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/WebGL2/) }))
      tico.setTheme("light")
      tico.fitTo([
        [0, 0],
        [1, 1],
      ])
      expect(tico.whenStyleReady(() => {})).toBeTypeOf("function")
      tico.destroy()
      expect(el.querySelector(".tico-map-fallback")).toBeNull()
    })

    it("honors custom fallback text, or none", () => {
      maps.restore()
      maps = mockTicoMaps({ webgl2: false })
      createTicoMap({ container: el, fallbackText: "No map here", onError: () => {} })
      expect(el.textContent).toBe("No map here")
      el.textContent = ""
      createTicoMap({ container: el, fallbackText: false, onError: () => {} })
      expect(el.querySelector(".tico-map-fallback")).toBeNull()
    })

    it("falls back when the style fails to load, and removes the map", async () => {
      const onError = vi.fn()
      const tico = createTicoMap({ container: el, theme: "dark", onError })
      const map = fake(tico)
      map.fire("error", { error: new Error("style 404") })
      expect(tico.map).toBeNull()
      expect(tico.ok).toBe(false)
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(map.removed).toBe(true)
      expect(el.querySelector(".tico-map-fallback")).not.toBeNull()
      expect(onError).toHaveBeenCalledTimes(1)
    })

    it("falls back when the basemap source fails, but only reports tile and app-source errors", async () => {
      const onError = vi.fn()
      const tico = createTicoMap({ container: el, theme: "dark", onError })
      const map = fake(tico)
      // The fake basemap has a "protomaps" source, recorded as basemap when the style is applied.
      await maps.settle()
      map.addSource("mine", { type: "geojson", data: { type: "FeatureCollection", features: [] } })
      map.fire("error", { error: new Error("tile"), sourceId: "protomaps", tile: {} })
      map.fire("error", { error: new Error("app source"), sourceId: "mine" })
      map.fire("error", { error: new Error("other") })
      expect(tico.ok).toBe(true)
      expect(onError).toHaveBeenCalledTimes(3)
      map.fire("error", { error: new Error("archive"), sourceId: "protomaps" })
      expect(tico.ok).toBe(false)
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(map.removed).toBe(true)
    })

    it("destroy right after a failure still removes the map once", async () => {
      const tico = createTicoMap({ container: el, onError: () => {} })
      const map = fake(tico)
      const remove = vi.spyOn(map, "remove")
      map.fire("error", { error: new Error("style") })
      tico.destroy()
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(remove).toHaveBeenCalledTimes(1)
      expect(el.querySelector(".tico-map-fallback")).toBeNull()
    })

    it("a failure stops the map's observers, even when onError throws", async () => {
      const observers: { disconnect: ReturnType<typeof vi.fn> }[] = []
      vi.stubGlobal(
        "ResizeObserver",
        class {
          disconnect = vi.fn()
          constructor() {
            observers.push(this)
          }
          observe() {}
        },
      )
      const tico = createTicoMap({
        container: el,
        onError: () => {
          throw new Error("app bug")
        },
      })
      const map = fake(tico)
      vi.spyOn(console, "error").mockImplementation(() => {})
      map.fire("error", { error: new Error("style") })
      expect(tico.ok).toBe(false)
      expect(observers[0]!.disconnect).toHaveBeenCalled()
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(map.removed).toBe(true)
      expect(el.querySelector(".tico-map-fallback")).not.toBeNull()
    })

    it("still removes the map when stop() throws", () => {
      const tico = createTicoMap({ container: el })
      const map = fake(tico)
      vi.spyOn(map, "stop").mockImplementation(() => {
        throw new Error("stop")
      })
      tico.destroy()
      expect(map.removed).toBe(true)
    })

    it("logs errors with console.error when there is no onError", () => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {})
      const tico = createTicoMap({ container: el })
      fake(tico).fire("error", { error: new Error("boom") })
      expect(log).toHaveBeenCalled()
    })
  })

  it("fills a missing sprite icon with a transparent image instead of console noise", () => {
    const tico = createTicoMap({ container: el })
    const map = fake(tico)
    map.fire("styleimagemissing", { id: "townhall" })
    expect(map.hasImage("townhall")).toBe(true)
    tico.destroy()
  })

  describe("sizing", () => {
    it("defers fitTo until the container has a size", () => {
      const tico = createTicoMap({ container: el })
      const map = fake(tico)
      const bounds: [[number, number], [number, number]] = [
        [0, 0],
        [1, 1],
      ]
      tico.fitTo(bounds, { padding: 20 })
      expect(map.fitBoundsCalls).toHaveLength(0)
      map.resize()
      expect(map.fitBoundsCalls).toHaveLength(0)
      setSize(el, 300, 200)
      map.resize()
      expect(map.fitBoundsCalls).toEqual([{ bounds, options: { animate: false, padding: 20 } }])
      tico.fitTo(bounds)
      expect(map.fitBoundsCalls).toHaveLength(2)
      tico.destroy()
    })

    it("a cancelled or replaced deferred fit never runs", () => {
      const tico = createTicoMap({ container: el })
      const map = fake(tico)
      const a: [[number, number], [number, number]] = [[0, 0], [1, 1]]
      const b: [[number, number], [number, number]] = [[5, 5], [6, 6]]
      const cancelA = tico.fitTo(a)
      tico.fitTo(b)
      cancelA() // a stale cancel doesn't drop the newer fit
      setSize(el, 300, 200)
      map.resize()
      expect(map.fitBoundsCalls.map((c) => c.bounds)).toEqual([b])
      const cancel = tico.fitTo(a)
      setSize(el, 0, 0)
      tico.fitTo(a)()
      cancel()
      setSize(el, 300, 200)
      map.resize()
      expect(map.fitBoundsCalls).toHaveLength(2)
      tico.destroy()
    })

    it("resizes the map from a ResizeObserver and disconnects it on destroy", () => {
      const observers: { cb: () => void; disconnect: ReturnType<typeof vi.fn> }[] = []
      vi.stubGlobal(
        "ResizeObserver",
        class {
          disconnect = vi.fn()
          constructor(public cb: () => void) {
            observers.push(this)
          }
          observe() {}
        },
      )
      const tico = createTicoMap({ container: el })
      const map = fake(tico)
      expect(map.options.trackResize).toBe(false)
      setSize(el, 300, 200)
      observers[0]!.cb()
      observers[0]!.cb()
      expect(map.resizeCount).toBe(1)
      tico.destroy()
      expect(observers[0]!.disconnect).toHaveBeenCalled()
    })
  })

  describe("destroy", () => {
    it("removes the map, the classes it added, and is safe to call twice", () => {
      const tico = createTicoMap({ container: el, theme: "dark" })
      const map = fake(tico)
      tico.destroy()
      tico.destroy()
      expect(map.removed).toBe(true)
      expect(tico.map).toBeNull()
      expect(el.classList.contains("tico-map")).toBe(false)
      expect(el.hasAttribute("data-tico-theme")).toBe(false)
      tico.setTheme("light")
      expect(map.styles).toHaveLength(1)
    })

    it("keeps a tico-map class the app put there itself", () => {
      el.className = "tico-map"
      createTicoMap({ container: el }).destroy()
      expect(el.classList.contains("tico-map")).toBe(true)
    })

    it("warns once when too many maps stay alive", () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
      const live = Array.from({ length: 10 }, () => createTicoMap({ container: document.createElement("div") }))
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn.mock.calls[0]![0]).toMatch(/destroy\(\)/)
      for (const tico of live) tico.destroy()
    })
  })
})

describe("carryOverlays", () => {
  const style = (sources: string[], layers: [string, string?][]): StyleSpecification => ({
    version: 8,
    sources: Object.fromEntries(sources.map((id) => [id, { type: "geojson", data: { type: "FeatureCollection", features: [] } }])),
    layers: layers.map(([id, source]) =>
      source ? { id, type: "line", source } : { id, type: "background" },
    ) as StyleSpecification["layers"],
  })

  it("carries app sources and layers, each before the basemap layer that followed it", () => {
    const base = { sources: new Set(["protomaps"]), layers: new Set(["bg", "roads", "labels"]) }
    const previous = style(
      ["protomaps", "rings"],
      [["bg"], ["roads", "protomaps"], ["rings", "rings"], ["labels", "protomaps"], ["top", "rings"]],
    )
    const next = style(["protomaps"], [["bg"], ["roads", "protomaps"], ["labels", "protomaps"]])
    const merged = carryOverlays(previous, next, base)
    expect(Object.keys(merged.sources)).toEqual(["protomaps", "rings"])
    expect(merged.layers.map((l) => l.id)).toEqual(["bg", "roads", "rings", "labels", "top"])
  })

  it("returns the next style untouched when there is no previous style", () => {
    const next = style(["protomaps"], [["bg"]])
    expect(carryOverlays(undefined, next, { sources: new Set(), layers: new Set() })).toBe(next)
  })
})
