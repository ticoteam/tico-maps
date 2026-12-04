import { afterEach, describe, expect, it } from "vitest"
import { createTicoMap, supportsWebGL2, ticoMapLibre } from "../src/index"
import { FakeLngLatBounds, FakeMap, FakeMarker, FakePopup, maplibreMock, mockTicoMaps } from "../src/testing"

let restore: (() => void) | null = null
afterEach(() => restore?.())

describe("@ticodev/maps/testing", () => {
  it("makes createTicoMap build fakes, and records them in order", async () => {
    const maps = mockTicoMaps()
    restore = maps.restore
    expect(supportsWebGL2()).toBe(true)
    expect(ticoMapLibre().Map).toBe(FakeMap)
    const a = createTicoMap({ container: document.createElement("div"), theme: "dark" })
    const b = createTicoMap({ container: document.createElement("div"), theme: "light" })
    expect(maps.maps).toHaveLength(2)
    expect(maps.last()?.style).toBe("https://maps.tico.dev/styles/light.json")
    await maps.settle()
    expect(maps.last()?.isStyleLoaded()).toBe(true)
    a.destroy()
    expect(maps.live()).toEqual([b.map])
  })

  it("restore puts the real classes back", () => {
    const maps = mockTicoMaps()
    maps.restore()
    expect(ticoMapLibre().Map).not.toBe(FakeMap)
  })

  it("can pretend WebGL2 is missing", () => {
    const maps = mockTicoMaps({ webgl2: false })
    restore = maps.restore
    expect(supportsWebGL2()).toBe(false)
  })

  it("fake markers and popups track their map", () => {
    const map = new FakeMap({ container: document.createElement("div") })
    const popup = new FakePopup().setLngLat([1, 2]).setText("Hi")
    const marker = new FakeMarker().setLngLat({ lng: 1, lat: 2 }).setPopup(popup).addTo(map)
    expect(map.markers.map((m) => m.lngLat)).toEqual([[1, 2]])
    expect(map.getCanvasContainer().contains(marker.getElement())).toBe(true)
    marker.togglePopup()
    expect(popup.isOpen()).toBe(true)
    expect(map.popups).toEqual([popup])
    map.remove()
    expect(map.markers).toHaveLength(0)
    expect(popup.isOpen()).toBe(false)
  })

  it("fake map refuses sources before its style loads, like MapLibre", async () => {
    const map = new FakeMap({ container: document.createElement("div"), style: "x" })
    expect(() => map.addSource("a", { type: "geojson" })).toThrow(/not done loading/)
    await map.ready()
    map.addSource("a", { type: "geojson", data: 1 })
    map.getSource("a")!.setData(2)
    expect(map.getSource("a")!.data).toBe(2)
    map.addLayer({ id: "l1" }).addLayer({ id: "l0" }, "l1")
    expect(map.layers.map((l) => l.id)).toEqual(["background", "l0", "l1"])
  })

  it("fake on() returns a subscription, like MapLibre 5+", () => {
    const map = new FakeMap({ container: document.createElement("div") })
    let calls = 0
    const sub = map.on("click", () => calls++)
    map.fire("click")
    sub.unsubscribe()
    map.fire("click")
    expect(calls).toBe(1)
  })

  it("fake LngLatBounds extends like MapLibre's", () => {
    const bounds = new FakeLngLatBounds()
    expect(bounds.isEmpty()).toBe(true)
    bounds.extend([-1, 5]).extend({ lng: 3, lat: -2 })
    expect(bounds.toArray()).toEqual([
      [-1, -2],
      [3, 5],
    ])
  })

  it("maplibreMock stands in for the whole module", () => {
    const mod = maplibreMock()
    expect(mod.Map).toBe(FakeMap)
    expect(mod.default.Marker).toBe(FakeMarker)
    expect(() => mod.addProtocol()).not.toThrow()
  })
})
