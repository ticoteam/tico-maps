import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { TicoMap, type TicoMapPin, type TicoMapRing } from "../src/react"
import { mockTicoMaps, type FakeMap, type TicoMapsMock } from "../src/testing"
import { mapLibreStyleQueue, setSize } from "./helpers"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let maps: TicoMapsMock
let host: HTMLDivElement
let root: Root

beforeEach(() => {
  maps = mockTicoMaps()
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  maps.restore()
})

const pins: TicoMapPin[] = [
  { lng: -122.42, lat: 37.77, color: "#e11d48", text: "1", label: "Home" },
  { lng: -122.4, lat: 37.79 },
  { lng: 0, lat: 120 }, // invalid: skipped
]
const rings: TicoMapRing[] = [{ lng: -122.42, lat: 37.77, radiusMeters: 1000, color: "#111" }]

async function render(ui: React.ReactNode) {
  await act(async () => root.render(ui))
  await act(() => maps.settle())
  return maps.last() as FakeMap
}

describe("<TicoMap />", () => {
  it("draws valid pins as markers and starts at the first pin", async () => {
    const map = await render(<TicoMap pins={pins} theme="dark" className="h-64" aria-label="Jobs map" />)
    expect(map.markers.map((m) => m.lngLat)).toEqual([
      [-122.42, 37.77],
      [-122.4, 37.79],
    ])
    expect(map.options.center).toEqual([-122.42, 37.77])
    expect(map.style).toBe("https://maps.tico.dev/styles/dark.json")
    const frame = host.firstElementChild as HTMLElement
    expect(frame.className).toBe("h-64")
    expect(frame.style.position).toBe("relative")
    const container = map.getContainer()
    expect(frame.firstElementChild).toBe(container)
    expect(container.classList.contains("tico-map")).toBe(true)
    expect(container.getAttribute("aria-label")).toBe("Jobs map")
    const first = map.markers[0]!.getElement()
    expect(first.textContent).toBe("1")
    expect(first.getAttribute("aria-label")).toBe("Home")
  })

  it("keeps MapLibre's container classes when the frame's className changes", async () => {
    const map = await render(<TicoMap theme="dark" className="a" />)
    await render(<TicoMap theme="dark" className="b" />)
    expect(map.getContainer().classList.contains("maplibregl-map")).toBe(true)
    expect((host.firstElementChild as HTMLElement).className).toBe("b")
  })

  it("opens a pin label on mouse hover", async () => {
    const map = await render(<TicoMap pins={pins} theme="light" />)
    const el = map.markers[0]!.getElement()
    el.dispatchEvent(Object.assign(new Event("pointerenter"), { pointerType: "mouse" }))
    expect(map.popups).toHaveLength(1)
    el.dispatchEvent(Object.assign(new Event("pointerleave"), { pointerType: "mouse" }))
    expect(map.popups).toHaveLength(0)
  })

  it("draws geodesic rings once the style loads", async () => {
    const map = await render(<TicoMap pins={pins} rings={rings} theme="light" />)
    const source = map.getSource("tico-map-rings")!
    const data = source.data as { features: { geometry: { coordinates: number[][] }; properties: object }[] }
    expect(data.features).toHaveLength(1)
    expect(data.features[0]!.geometry.coordinates).toHaveLength(65)
    expect(data.features[0]!.properties).toEqual({ color: "#111", width: 1 })
    expect(map.getLayer("tico-map-rings")?.type).toBe("line")
  })

  it("fits to pins and rings once the map has a size", async () => {
    await act(async () => root.render(<TicoMap pins={pins} rings={rings} fit theme="light" />))
    const map = maps.last()!
    expect(map.fitBoundsCalls).toHaveLength(0)
    setSize(map.getContainer(), 400, 300)
    act(() => {
      map.resize()
    })
    expect(map.fitBoundsCalls).toHaveLength(1)
    expect(map.fitBoundsCalls[0]!.options).toMatchObject({ padding: 40, maxZoom: 15 })
  })

  it("drops a deferred fit when the pins change before the map is shown", async () => {
    await act(async () => root.render(<TicoMap pins={pins} fit theme="light" />))
    await act(async () => root.render(<TicoMap pins={pins} fit={false} theme="light" />))
    const map = maps.last()!
    setSize(map.getContainer(), 400, 300)
    act(() => {
      map.resize()
    })
    expect(map.fitBoundsCalls).toHaveLength(0)
  })

  it("lets mapOptions set the camera when the top-level props are unset", async () => {
    const map = await render(<TicoMap theme="light" mapOptions={{ center: [10, 20], zoom: 4, minZoom: 2, maxZoom: 8 }} />)
    expect(map.options).toMatchObject({ center: [10, 20], zoom: 4, minZoom: 2, maxZoom: 8 })
    const other = await render(<TicoMap key="b" theme="light" zoom={6} maxZoom={9} mapOptions={{ zoom: 4, maxZoom: 8 }} />)
    expect(other.options).toMatchObject({ zoom: 6, maxZoom: 9 })
    const objectCenter = await render(<TicoMap key="c" theme="light" mapOptions={{ center: { lng: 10, lat: 20 } }} />)
    expect(objectCenter.options).toMatchObject({ center: [10, 20], zoom: 12 })
  })

  it("keeps rings through a theme swap", async () => {
    const map = await render(<TicoMap rings={rings} theme="light" />)
    await render(<TicoMap rings={rings} theme="dark" />)
    expect(map.getLayer("tico-map-rings")).toBeDefined()
    expect(map.getSource("tico-map-rings")).toBeDefined()
  })

  it("keeps rings through a theme swap that hangs, then fails and rolls back", async () => {
    const onError = vi.fn()
    const map = await render(<TicoMap rings={rings} theme="light" onError={onError} />)
    const queue = mapLibreStyleQueue(map)
    queue.hang("https://maps.tico.dev/styles/dark.json")
    await render(<TicoMap rings={rings} theme="dark" onError={onError} />)
    act(() => {
      map.fire("error", { error: new Error("503 dark.json") })
    })
    await act(() => maps.settle())
    expect(onError).toHaveBeenCalledTimes(1)
    expect(map.getLayer("background")).toBeDefined()
    expect(map.getLayer("tico-map-rings")).toBeDefined()
    const data = map.getSource("tico-map-rings")!.data as { features: unknown[] }
    expect(data.features).toHaveLength(1)
  })

  it("draws rings again after a style that arrives without them", async () => {
    const map = await render(<TicoMap rings={rings} theme="light" />)
    act(() => {
      map.setStyle("https://example.com/custom.json")
    })
    expect(map.getLayer("tico-map-rings")).toBeUndefined()
    await act(() => maps.settle())
    expect(map.getLayer("tico-map-rings")).toBeDefined()
    // Newer rings are the ones drawn after the next style.
    const moved: TicoMapRing[] = [{ lng: 1, lat: 1, radiusMeters: 500 }, ...rings]
    await render(<TicoMap rings={moved} theme="light" />)
    act(() => {
      map.setStyle("https://example.com/other.json")
    })
    await act(() => maps.settle())
    expect((map.getSource("tico-map-rings")!.data as { features: unknown[] }).features).toHaveLength(2)
  })

  it("draws rings again after a style diff that dropped them (style.load without styledataloading)", async () => {
    const map = await render(<TicoMap rings={rings} theme="light" />)
    act(() => {
      map.removeLayer("tico-map-rings")
      map.removeSource("tico-map-rings")
      map.fire("style.load")
    })
    expect(map.getLayer("tico-map-rings")).toBeDefined()
  })

  it("draws the ring layer again after a style diff that kept only its source", async () => {
    const map = await render(<TicoMap rings={rings} theme="light" />)
    act(() => {
      map.removeLayer("tico-map-rings")
      map.fire("style.load")
    })
    expect(map.getLayer("tico-map-rings")).toBeDefined()
  })

  it("switches theme without recreating the map or losing pins", async () => {
    const map = await render(<TicoMap pins={pins} rings={rings} theme="light" />)
    await render(<TicoMap pins={pins} rings={rings} theme="dark" />)
    expect(maps.maps).toHaveLength(1)
    expect(map.styles).toEqual(["https://maps.tico.dev/styles/light.json", "https://maps.tico.dev/styles/dark.json"])
    expect(map.markers).toHaveLength(2)
  })

  it("redraws pins when the array changes", async () => {
    const map = await render(<TicoMap pins={pins} theme="light" />)
    await render(<TicoMap pins={[{ lng: 1, lat: 1 }]} theme="light" />)
    expect(map.markers.map((m) => m.lngLat)).toEqual([[1, 1]])
  })

  it("removes the map on unmount", async () => {
    const map = await render(<TicoMap pins={pins} theme="light" />)
    act(() => root.render(null))
    expect(map.removed).toBe(true)
    expect(map.markers).toHaveLength(0)
  })

  it("shows the fallback without WebGL2 and calls onReady/onError", async () => {
    maps.restore()
    maps = mockTicoMaps({ webgl2: false })
    const onReady = vi.fn()
    const onError = vi.fn()
    await act(async () => root.render(<TicoMap pins={pins} onReady={onReady} onError={onError} />))
    expect(host.textContent).toBe("Map unavailable")
    expect(onReady).toHaveBeenCalledWith(expect.objectContaining({ map: null, ok: false }))
    expect(onError).toHaveBeenCalled()
  })
})
