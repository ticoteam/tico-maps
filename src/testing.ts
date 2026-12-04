/**
 * `@ticodev/maps/testing`: fakes that need no WebGL, for Vitest, Jest or any jsdom/happy-dom test.
 *
 * ```ts
 * import { mockTicoMaps } from "@ticodev/maps/testing"
 * const maps = mockTicoMaps()            // in beforeEach; maps.restore() in afterEach
 * render(<Page />)
 * expect(maps.last()?.markers.map((m) => m.lngLat)).toEqual([[-122.42, 37.77]])
 * ```
 *
 * No module mocking needed: `createTicoMap()` and `<TicoMap />` build with these fakes while the
 * mock is installed. For your own direct `maplibre-gl` imports, use {@link maplibreMock}.
 */
import type { TicoMapLibreClasses, TicoTestingHook } from "./state"

type Listener = (event: any) => void
type LngLatTuple = [number, number]
type LngLatInput = LngLatTuple | { lng: number; lat: number } | { lon: number; lat: number }

const TICO_GLOBAL_KEY = Symbol.for("@ticodev/maps")

function toTuple(input: LngLatInput): LngLatTuple {
  if (Array.isArray(input)) return [input[0], input[1]]
  if ("lng" in input) return [input.lng, input.lat]
  return [input.lon, input.lat]
}

/** A deep copy of plain JSON; other objects (a canvas source's `<canvas>`) are kept as is. */
function copyJson<T>(value: T): T {
  if (Array.isArray(value)) return value.map(copyJson) as T
  if (value && typeof value === "object") {
    const proto = Object.getPrototypeOf(value)
    if (proto !== Object.prototype && proto !== null) return value
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copyJson(item)])) as T
  }
  return value
}

/** A tiny event emitter matching MapLibre's `on`/`off`/`once`/`fire`. */
class FakeEvented {
  private listeners = new Map<string, Set<Listener>>()

  /** Like MapLibre 5+, returns a subscription whose `unsubscribe()` removes the listener. */
  on(type: string, ...args: unknown[]): { unsubscribe(): void } {
    const listener = args[args.length - 1] as Listener
    let set = this.listeners.get(type)
    if (!set) this.listeners.set(type, (set = new Set()))
    set.add(listener)
    return { unsubscribe: () => this.off(type, ...args) }
  }

  off(type: string, ...args: unknown[]): this {
    this.listeners.get(type)?.delete(args[args.length - 1] as Listener)
    return this
  }

  once(type: string, listener?: Listener): any {
    if (!listener) return new Promise((resolve) => this.once(type, resolve))
    const wrapped: Listener = (event) => {
      this.off(type, wrapped)
      listener(event)
    }
    this.on(type, wrapped)
    return this
  }

  /** Calls every listener for `type` with `{ type, target, ...data }`. */
  fire(type: string, data: Record<string, unknown> = {}): this {
    const event = { type, target: this, ...data }
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event)
    return this
  }

  listens(type: string): boolean {
    return (this.listeners.get(type)?.size ?? 0) > 0
  }
}

export class FakeLngLatBounds {
  sw: LngLatTuple | null = null
  ne: LngLatTuple | null = null

  constructor(sw?: LngLatInput, ne?: LngLatInput) {
    if (sw) this.extend(sw)
    if (ne) this.extend(ne)
  }

  extend(point: LngLatInput | FakeLngLatBounds | [LngLatTuple, LngLatTuple]): this {
    if (point instanceof FakeLngLatBounds) {
      if (point.sw) this.extend(point.sw)
      if (point.ne) this.extend(point.ne)
      return this
    }
    if (Array.isArray(point) && Array.isArray(point[0])) {
      const pair = point as [LngLatTuple, LngLatTuple]
      this.extend(pair[0])
      return this.extend(pair[1])
    }
    const [lng, lat] = toTuple(point as LngLatInput)
    this.sw = this.sw ? [Math.min(this.sw[0], lng), Math.min(this.sw[1], lat)] : [lng, lat]
    this.ne = this.ne ? [Math.max(this.ne[0], lng), Math.max(this.ne[1], lat)] : [lng, lat]
    return this
  }

  isEmpty(): boolean {
    return this.sw == null
  }

  getSouthWest() {
    return this.sw ? { lng: this.sw[0], lat: this.sw[1] } : undefined
  }

  getNorthEast() {
    return this.ne ? { lng: this.ne[0], lat: this.ne[1] } : undefined
  }

  toArray(): [LngLatTuple, LngLatTuple] | [] {
    return this.sw && this.ne ? [this.sw, this.ne] : []
  }
}

export class FakePopup extends FakeEvented {
  options: Record<string, unknown>
  lngLat: LngLatTuple | null = null
  content: string | Node | null = null
  map: FakeMap | null = null

  constructor(options: Record<string, unknown> = {}) {
    super()
    this.options = options
  }

  setLngLat(lngLat: LngLatInput): this {
    this.lngLat = toTuple(lngLat)
    return this
  }

  getLngLat() {
    return this.lngLat ? { lng: this.lngLat[0], lat: this.lngLat[1] } : undefined
  }

  setText(text: string): this {
    this.content = text
    return this
  }

  setHTML(html: string): this {
    this.content = html
    return this
  }

  setDOMContent(node: Node): this {
    this.content = node
    return this
  }

  addTo(map: FakeMap): this {
    if (this.map === map) return this
    this.remove()
    this.map = map
    map.popups.push(this)
    this.fire("open")
    return this
  }

  remove(): this {
    if (!this.map) return this
    const list = this.map.popups
    list.splice(list.indexOf(this), 1)
    this.map = null
    this.fire("close")
    return this
  }

  isOpen(): boolean {
    return this.map != null
  }
}

export class FakeMarker extends FakeEvented {
  options: Record<string, unknown>
  element: HTMLElement
  lngLat: LngLatTuple | null = null
  map: FakeMap | null = null
  popup: FakePopup | null = null

  constructor(options: { element?: HTMLElement } & Record<string, unknown> = {}) {
    super()
    this.options = options
    this.element = options.element ?? document.createElement("div")
  }

  setLngLat(lngLat: LngLatInput): this {
    this.lngLat = toTuple(lngLat)
    return this
  }

  getLngLat() {
    return this.lngLat ? { lng: this.lngLat[0], lat: this.lngLat[1] } : undefined
  }

  getElement(): HTMLElement {
    return this.element
  }

  setPopup(popup?: FakePopup | null): this {
    this.popup = popup ?? null
    return this
  }

  getPopup(): FakePopup | null {
    return this.popup
  }

  togglePopup(): this {
    if (this.popup && this.map) {
      if (this.popup.isOpen()) this.popup.remove()
      else this.popup.addTo(this.map)
    }
    return this
  }

  addTo(map: FakeMap): this {
    this.remove()
    this.map = map
    map.markers.push(this)
    map.getCanvasContainer().append(this.element)
    return this
  }

  remove(): this {
    if (!this.map) return this
    const list = this.map.markers
    list.splice(list.indexOf(this), 1)
    this.element.remove()
    this.popup?.remove()
    this.map = null
    return this
  }
}

export class FakeNavigationControl {
  options: Record<string, unknown>
  constructor(options: Record<string, unknown> = {}) {
    this.options = options
  }
  onAdd(): HTMLElement {
    const el = document.createElement("div")
    el.className = "maplibregl-ctrl maplibregl-ctrl-group"
    return el
  }
  onRemove(): void {}
}

interface FakeLayer {
  id: string
  type?: string
  source?: unknown
  [key: string]: unknown
}

/** A fake GeoJSON (or any) source: `setData` records the latest data. */
export class FakeSource {
  constructor(
    public id: string,
    public spec: Record<string, unknown>,
  ) {}
  get data(): unknown {
    return this.spec.data
  }
  setData(data: unknown): this {
    this.spec = { ...this.spec, data }
    return this
  }
}

const noopHandler = () => ({ enable() {}, disable() {}, disableRotation() {}, enableRotation() {}, isEnabled: () => true })

/**
 * A fake `maplibregl.Map`. Each `setStyle()` (or a `style` option) fires `style.load` on a
 * microtask, and `load` after the first; `await map.ready()` waits for it. A style URL loads a
 * fake basemap and a style object is used as given; a `transformStyle` runs on that, and the
 * sources and layers it returns are what the map keeps, as in MapLibre. It records markers, popups, sources, layers, controls, styles and `fitBounds` calls.
 */
export class FakeMap extends FakeEvented {
  /** What every fake style "fetch" returns: one vector source and a background layer. */
  static basemap: { version: 8; sources: Record<string, Record<string, unknown>>; layers: FakeLayer[] } = {
    version: 8,
    sources: { protomaps: { type: "vector", url: "pmtiles://fake.pmtiles" } },
    layers: [{ id: "background", type: "background" }],
  }

  options: Record<string, any>
  container: HTMLElement
  /** Every style URL (or object) passed, in order. */
  styles: unknown[] = []
  markers: FakeMarker[] = []
  popups: FakePopup[] = []
  sources: Record<string, FakeSource> = {}
  layers: FakeLayer[] = []
  controls: { control: unknown; position?: string }[] = []
  images: Record<string, unknown> = {}
  fitBoundsCalls: { bounds: unknown; options?: Record<string, unknown> }[] = []
  center: LngLatTuple
  zoom: number
  removed = false
  styleLoaded = false
  resizeCount = 0
  touchZoomRotate = noopHandler()
  keyboard = noopHandler()
  dragRotate = noopHandler()
  scrollZoom = noopHandler()
  dragPan = noopHandler()
  private canvasContainer: HTMLElement
  private pendingStyleLoad: Promise<void> = Promise.resolve()
  private everLoaded = false

  constructor(options: Record<string, any>) {
    super()
    this.options = options
    const container = typeof options.container === "string" ? document.getElementById(options.container) : options.container
    if (!container) throw new Error("FakeMap: container not found")
    this.container = container
    this.center = options.center ? toTuple(options.center) : [0, 0]
    this.zoom = options.zoom ?? 0
    this.canvasContainer = document.createElement("div")
    this.canvasContainer.className = "maplibregl-canvas-container"
    container.classList.add("maplibregl-map")
    container.append(this.canvasContainer)
    if (options.attributionControl !== false) {
      const attrib = document.createElement("details")
      attrib.className = "maplibregl-ctrl maplibregl-ctrl-attrib maplibregl-compact"
      const button = document.createElement("summary")
      button.className = "maplibregl-ctrl-attrib-button"
      attrib.append(button)
      container.append(attrib)
    }
    registry?.onCreate(this)
    if (options.style != null) this.setStyle(options.style)
  }

  /** Resolves after the next `style.load` (or now, if nothing is pending). */
  ready(): Promise<void> {
    return this.pendingStyleLoad
  }

  setStyle(style: unknown, options: { diff?: boolean; transformStyle?: (prev: any, next: any) => any } = {}): this {
    const previous = this.styles.length > 0 ? this.getStyle() : undefined
    this.styles.push(style)
    this.styleLoaded = false
    this.fire("styledataloading", { dataType: "style" })
    // A style object is used as given; a URL "fetches" the fake basemap.
    const given = style as { layers?: unknown } | null
    const basemap = copyJson(
      given && typeof given === "object" && Array.isArray(given.layers) ? (given as typeof FakeMap.basemap) : FakeMap.basemap,
    )
    const next = options.transformStyle ? options.transformStyle(previous, basemap) : basemap
    this.sources = Object.fromEntries(
      Object.entries((next?.sources ?? {}) as Record<string, Record<string, unknown>>).map(([id, spec]) => [
        id,
        new FakeSource(id, spec),
      ]),
    )
    this.layers = ((next?.layers ?? []) as FakeLayer[]).map((layer) => ({ ...layer }))
    this.pendingStyleLoad = Promise.resolve().then(() => {
      if (this.removed || this.style !== style) return
      this.styleLoaded = true
      this.fire("style.load")
      if (!this.everLoaded) {
        this.everLoaded = true
        this.fire("load")
      }
    })
    return this
  }

  /** The current style URL (or object). */
  get style(): unknown {
    return this.styles[this.styles.length - 1]
  }

  getStyle() {
    return {
      version: 8,
      sources: Object.fromEntries(Object.entries(this.sources).map(([id, s]) => [id, s.spec])),
      layers: this.layers.map((l) => ({ ...l })),
    }
  }

  isStyleLoaded(): boolean {
    return this.styleLoaded
  }

  loaded(): boolean {
    return this.styleLoaded
  }

  getContainer(): HTMLElement {
    return this.container
  }

  getCanvasContainer(): HTMLElement {
    return this.canvasContainer
  }

  getCanvas(): HTMLCanvasElement {
    return document.createElement("canvas")
  }

  addControl(control: { onAdd?: (map: unknown) => HTMLElement }, position?: string): this {
    this.controls.push({ control, position })
    return this
  }

  removeControl(control: unknown): this {
    this.controls = this.controls.filter((c) => c.control !== control)
    return this
  }

  hasControl(control: unknown): boolean {
    return this.controls.some((c) => c.control === control)
  }

  addSource(id: string, spec: Record<string, unknown>): this {
    if (!this.styleLoaded) throw new Error("FakeMap: Style is not done loading")
    if (this.sources[id]) throw new Error(`FakeMap: source "${id}" already exists`)
    this.sources[id] = new FakeSource(id, spec)
    return this
  }

  getSource(id: string): FakeSource | undefined {
    return this.sources[id]
  }

  removeSource(id: string): this {
    delete this.sources[id]
    return this
  }

  addLayer(layer: FakeLayer, beforeId?: string): this {
    if (!this.styleLoaded) throw new Error("FakeMap: Style is not done loading")
    const at = beforeId ? this.layers.findIndex((l) => l.id === beforeId) : -1
    if (at >= 0) this.layers.splice(at, 0, layer)
    else this.layers.push(layer)
    return this
  }

  getLayer(id: string): FakeLayer | undefined {
    return this.layers.find((l) => l.id === id)
  }

  removeLayer(id: string): this {
    this.layers = this.layers.filter((l) => l.id !== id)
    return this
  }

  setPaintProperty(id: string, name: string, value: unknown): this {
    const layer = this.getLayer(id)
    if (layer) layer.paint = { ...(layer.paint as object), [name]: value }
    return this
  }

  setLayoutProperty(id: string, name: string, value: unknown): this {
    const layer = this.getLayer(id)
    if (layer) layer.layout = { ...(layer.layout as object), [name]: value }
    return this
  }

  setFilter(id: string, filter: unknown): this {
    const layer = this.getLayer(id)
    if (layer) layer.filter = filter
    return this
  }

  addImage(id: string, image: unknown): this {
    this.images[id] = image
    return this
  }

  hasImage(id: string): boolean {
    return id in this.images
  }

  removeImage(id: string): this {
    delete this.images[id]
    return this
  }

  fitBounds(bounds: unknown, options?: Record<string, unknown>): this {
    this.fitBoundsCalls.push({ bounds, options })
    return this
  }

  getCenter() {
    return { lng: this.center[0], lat: this.center[1] }
  }

  setCenter(center: LngLatInput): this {
    this.center = toTuple(center)
    return this
  }

  getZoom(): number {
    return this.zoom
  }

  setZoom(zoom: number): this {
    this.zoom = zoom
    return this
  }

  jumpTo(options: { center?: LngLatInput; zoom?: number }): this {
    if (options.center) this.center = toTuple(options.center)
    if (options.zoom != null) this.zoom = options.zoom
    return this
  }

  easeTo(options: { center?: LngLatInput; zoom?: number }): this {
    return this.jumpTo(options)
  }

  flyTo(options: { center?: LngLatInput; zoom?: number }): this {
    return this.jumpTo(options)
  }

  resize(): this {
    this.resizeCount += 1
    this.fire("resize")
    return this
  }

  triggerRepaint(): void {}

  stop(): this {
    return this
  }

  remove(): void {
    if (this.removed) return
    this.removed = true
    for (const marker of [...this.markers]) marker.remove()
    for (const popup of [...this.popups]) popup.remove()
    this.canvasContainer.remove()
    this.container.querySelector(".maplibregl-ctrl-attrib")?.remove()
    this.container.classList.remove("maplibregl-map")
    this.fire("remove")
  }
}

/** The fake classes, shaped like `TicoMapLibreClasses`. */
export const fakeMapLibreClasses = {
  Map: FakeMap,
  Marker: FakeMarker,
  Popup: FakePopup,
  LngLatBounds: FakeLngLatBounds,
  NavigationControl: FakeNavigationControl,
}

/**
 * A stand-in for the whole `maplibre-gl` module, for code that imports it directly:
 *
 * ```ts
 * vi.mock("maplibre-gl", async () => (await import("@ticodev/maps/testing")).maplibreMock())
 * jest.mock("maplibre-gl", () => require("@ticodev/maps/testing").maplibreMock())
 * ```
 */
export function maplibreMock() {
  const noop = () => {}
  const mod = {
    ...fakeMapLibreClasses,
    AttributionControl: FakeNavigationControl,
    ScaleControl: FakeNavigationControl,
    GeolocateControl: FakeNavigationControl,
    FullscreenControl: FakeNavigationControl,
    addProtocol: noop,
    removeProtocol: noop,
    setWorkerUrl: noop,
    getWorkerUrl: () => "",
    setRTLTextPlugin: () => Promise.resolve(),
    getVersion: () => "0.0.0-fake",
  }
  return { ...mod, default: mod }
}

export interface MockTicoMapsOptions {
  /** Pretend the browser has WebGL2 (default true). `false` exercises the fallback panel. */
  webgl2?: boolean
}

export interface TicoMapsMock {
  /** Every fake map created since the mock was installed, oldest first. */
  readonly maps: FakeMap[]
  /** The newest fake map. */
  last(): FakeMap | undefined
  /** Maps not yet removed. */
  live(): FakeMap[]
  /** Waits for every pending `style.load` (call after rendering, before asserting on rings/layers). */
  settle(): Promise<void>
  /** Uninstalls the mock; later maps are real again. */
  restore(): void
}

let registry: { onCreate(map: FakeMap): void } | null = null

/**
 * Makes `createTicoMap()` and `<TicoMap />` use fakes (no WebGL, no network) until `restore()`.
 * Installing again replaces the previous mock.
 */
export function mockTicoMaps(options: MockTicoMapsOptions = {}): TicoMapsMock {
  const g = globalThis as unknown as Record<symbol, { testing?: TicoTestingHook } | undefined>
  const state = (g[TICO_GLOBAL_KEY] ??= { protocols: new WeakSet(), liveMaps: 0, warnedLiveMaps: false } as never)
  const maps: FakeMap[] = []
  const hook: TicoTestingHook = {
    classes: fakeMapLibreClasses as unknown as TicoMapLibreClasses,
    webgl2: options.webgl2 ?? true,
  }
  state!.testing = hook
  const own = { onCreate: (map: FakeMap) => maps.push(map) }
  registry = own
  return {
    maps,
    last: () => maps[maps.length - 1],
    live: () => maps.filter((m) => !m.removed),
    settle: async () => {
      for (let i = 0; i < 3; i++) {
        await Promise.all(maps.map((m) => m.ready()))
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    },
    restore: () => {
      if (state!.testing === hook) delete state!.testing
      if (registry === own) registry = null
    },
  }
}
