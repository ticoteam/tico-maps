import {
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  Popup,
  type ControlPosition,
  type ErrorEvent as MapLibreErrorEvent,
  type FitBoundsOptions,
  type LngLatBoundsLike,
  type MapOptions,
  type StyleSpecification,
} from "maplibre-gl"
import { keepAttributionCollapsed } from "./attribution"
import { registerTicoProtocol } from "./protocol"
import { ticoGlobal, type TicoMapLibreClasses } from "./state"
import {
  darkSchemeQuery,
  normalizeBaseUrl,
  resolveTheme,
  ticoMapStyleUrl,
  type TicoMapTheme,
  type TicoResolvedTheme,
} from "./style"
import { supportsWebGL2 } from "./webgl"

const REAL_CLASSES: TicoMapLibreClasses = { Map: MapLibreMap, Marker, Popup, LngLatBounds, NavigationControl }

/** Above this many live maps on one page we warn once: browsers cap WebGL contexts at about 16. */
const LIVE_MAP_WARNING = 8

/**
 * The MapLibre classes `@tico/maps` uses: the real `maplibre-gl` ones, or fakes while
 * `mockTicoMaps()` from `@tico/maps/testing` is installed. Build markers and popups with these
 * to keep your own map code testable without WebGL.
 */
export function ticoMapLibre(): TicoMapLibreClasses {
  return ticoGlobal().testing?.classes ?? REAL_CLASSES
}

export interface TicoMapOptions extends Omit<MapOptions, "container" | "style"> {
  /** The element (or its id) to draw into. Give it a size; the map fills it. */
  container: HTMLElement | string
  /** `auto` (default) follows `prefers-color-scheme` live until you call `setTheme()`. */
  theme?: TicoMapTheme
  /** Your own host with the same `/styles/{dark,light}.json` layout. Default {@link TICO_MAPS_DEFAULT_URL}. */
  baseUrl?: string
  /** MapLibre 6+ worker file URL once bundled (e.g. Vite `maplibre-gl/dist/maplibre-gl-worker.mjs?url`). */
  workerUrl?: string
  /** Zoom buttons (no compass). `true` puts them top-left. Default: none. */
  navigation?: boolean | ControlPosition
  /** Allow rotating and pitching. Default false: most app maps stay north-up and flat. */
  rotation?: boolean
  /** Text shown in place of the map when WebGL2 is missing or the basemap fails. `false` shows nothing. */
  fallbackText?: string | false
  /** Called for map errors (instead of MapLibre's `console.error`) and when the fallback is shown. */
  onError?: (error: unknown) => void
}

export interface TicoMapInstance {
  /** The MapLibre map, or null when WebGL2 is missing, the basemap failed, or after `destroy()`. */
  readonly map: MapLibreMap | null
  readonly container: HTMLElement
  /** False when the fallback is showing instead of a map. */
  readonly ok: boolean
  /** The theme you asked for (`auto` included). */
  readonly theme: TicoMapTheme
  /** The theme in use now: `dark` or `light`. */
  readonly resolvedTheme: TicoResolvedTheme
  /** The style URL in use now. */
  readonly styleUrl: string
  /**
   * Switches theme. Sources and layers you added (rings, routes, 3D buildings) are carried into the
   * new style; DOM markers and popups stay as they are. Feature-state and images added with
   * `addImage()` are not carried.
   */
  setTheme(theme: TicoMapTheme): void
  /** `fitBounds`, deferred until the container has a size (hidden tabs, pages not yet shown). */
  fitTo(bounds: LngLatBoundsLike, options?: FitBoundsOptions): void
  /** Runs `callback` once the current style is loaded (now, if it already is). Returns a cancel. */
  whenStyleReady(callback: (map: MapLibreMap) => void): () => void
  /** Stops the map and removes it, its observers and listeners. Safe to call more than once. */
  destroy(): void
}

interface BasemapIds {
  sources: Set<string>
  layers: Set<string>
}

function resolveContainer(container: HTMLElement | string): HTMLElement {
  if (typeof container !== "string") return container
  const el = document.getElementById(container)
  if (!el) throw new Error(`@tico/maps: no element with id "${container}"`)
  return el
}

function basemapIds(style: StyleSpecification | undefined): BasemapIds {
  return {
    sources: new Set(Object.keys(style?.sources ?? {})),
    layers: new Set((style?.layers ?? []).map((layer) => layer.id)),
  }
}

/**
 * The next basemap style plus every source and layer the app added to the previous one. Each
 * carried layer keeps its place: it goes before the basemap layer that followed it before.
 */
export function carryOverlays(
  previous: StyleSpecification | undefined,
  next: StyleSpecification,
  previousBase: BasemapIds,
): StyleSpecification {
  if (!previous) return next
  const sources = { ...next.sources }
  for (const [id, source] of Object.entries(previous.sources ?? {})) {
    if (!previousBase.sources.has(id) && !(id in sources)) sources[id] = source
  }
  const layers = [...next.layers]
  const nextIds = new Set(layers.map((layer) => layer.id))
  const prevLayers = previous.layers ?? []
  prevLayers.forEach((layer, i) => {
    if (previousBase.layers.has(layer.id) || nextIds.has(layer.id)) return
    if ("source" in layer && typeof layer.source === "string" && !(layer.source in sources)) return
    const anchor = prevLayers.slice(i + 1).find((l) => previousBase.layers.has(l.id) && nextIds.has(l.id))
    const at = anchor ? layers.findIndex((l) => l.id === anchor.id) : -1
    if (at >= 0) layers.splice(at, 0, layer)
    else layers.push(layer)
    nextIds.add(layer.id)
  })
  return { ...next, sources, layers }
}

/** A transparent 1×1 image, so a gap in the basemap sprite never shows up as console noise. */
const EMPTY_IMAGE = { width: 1, height: 1, data: new Uint8Array(4) }

/**
 * Creates a MapLibre map on Tico Maps tiles: no API key, no billing.
 *
 * ```ts
 * const tico = createTicoMap({ container: el, center: [-122.42, 37.77], zoom: 12 })
 * tico.setTheme("dark")
 * tico.destroy()
 * ```
 *
 * Without WebGL2 (or when the basemap can't load) the container shows a quiet "Map unavailable"
 * panel and `map` is null, so calling code keeps working.
 */
export function createTicoMap(options: TicoMapOptions): TicoMapInstance {
  const {
    container: containerOption,
    theme: initialTheme = "auto",
    baseUrl: baseUrlOption,
    workerUrl,
    navigation = false,
    rotation = false,
    fallbackText = "Map unavailable",
    onError,
    attributionControl,
    ...mapOptions
  } = options
  const container = resolveContainer(containerOption)
  const baseUrl = normalizeBaseUrl(baseUrlOption)
  const classes = ticoMapLibre()
  const state = ticoGlobal()

  let theme: TicoMapTheme = initialTheme
  let resolved: TicoResolvedTheme = resolveTheme(theme)
  let styleUrl = ticoMapStyleUrl(resolved, baseUrl)
  let map: MapLibreMap | null = null
  let failed = false
  let destroyed = false
  let counted = false
  let styleLoaded = false
  let base: BasemapIds = { sources: new Set(), layers: new Set() }
  let baseFromSwap = false
  let pendingFit: { bounds: LngLatBoundsLike; options?: FitBoundsOptions } | null = null
  let fallbackEl: HTMLElement | null = null
  const styleWaiters = new Set<(map: MapLibreMap) => void>()
  const cleanups: (() => void)[] = []

  const addedClass = !container.classList.contains("tico-map")
  container.classList.add("tico-map")
  container.setAttribute("data-tico-theme", resolved)

  const report = (error: unknown) => {
    if (onError) onError(error)
    else console.error(error)
  }

  const showFallback = () => {
    if (fallbackText === false || fallbackEl || destroyed) return
    fallbackEl = document.createElement("div")
    fallbackEl.className = "tico-map-fallback"
    fallbackEl.setAttribute("role", "status")
    fallbackEl.textContent = fallbackText
    container.append(fallbackEl)
  }

  /** A map that failed: already out of `map`, removed on the next task. */
  let doomed: MapLibreMap | null = null

  const removeMap = () => {
    const targets = [map, doomed]
    map = null
    doomed = null
    styleLoaded = false
    styleWaiters.clear()
    if (counted) {
      counted = false
      state.liveMaps = Math.max(0, state.liveMaps - 1)
    }
    for (const target of targets) {
      if (!target) continue
      try {
        target.stop()
        target.remove()
      } catch (err) {
        report(err)
      }
    }
  }

  /** No basemap: drop the map (and its focusable controls) and say so, instead of floating pins. */
  const fail = (error: unknown) => {
    if (failed || destroyed) return
    failed = true
    report(error)
    // Removing the map inside its own event handler is unsafe; do it on the next task.
    doomed = map
    map = null
    styleLoaded = false
    setTimeout(() => {
      if (destroyed) return
      removeMap()
      showFallback()
    }, 0)
  }

  const applyTheme = () => {
    resolved = resolveTheme(theme)
    container.setAttribute("data-tico-theme", resolved)
    const url = ticoMapStyleUrl(resolved, baseUrl)
    if (url === styleUrl) return
    styleUrl = url
    if (!map) return
    styleLoaded = false
    map.setStyle(url, {
      transformStyle: (previous, next) => {
        const merged = carryOverlays(previous, next, base)
        base = basemapIds(next)
        baseFromSwap = true
        return merged
      },
    })
  }

  // `auto` follows the device setting live, until an explicit setTheme().
  const query = darkSchemeQuery()
  const onSchemeChange = () => {
    if (theme === "auto") applyTheme()
  }
  if (query) {
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", onSchemeChange)
      cleanups.push(() => query.removeEventListener("change", onSchemeChange))
    } else if (typeof query.addListener === "function") {
      query.addListener(onSchemeChange)
      cleanups.push(() => query.removeListener(onSchemeChange))
    }
  }

  const instance: TicoMapInstance = {
    get map() {
      return map
    },
    container,
    get ok() {
      return !failed && !destroyed
    },
    get theme() {
      return theme
    },
    get resolvedTheme() {
      return resolved
    },
    get styleUrl() {
      return styleUrl
    },
    setTheme(next) {
      if (destroyed) return
      theme = next
      applyTheme()
    },
    fitTo(bounds, fitOptions) {
      if (!map) return
      if (container.clientWidth > 0 && container.clientHeight > 0) {
        pendingFit = null
        map.fitBounds(bounds, { animate: false, ...fitOptions })
      } else {
        pendingFit = { bounds, options: fitOptions }
      }
    },
    whenStyleReady(callback) {
      if (map && styleLoaded) {
        callback(map)
        return () => {}
      }
      styleWaiters.add(callback)
      return () => styleWaiters.delete(callback)
    },
    destroy() {
      if (destroyed) return
      destroyed = true
      for (const cleanup of cleanups.splice(0).reverse()) cleanup()
      removeMap()
      fallbackEl?.remove()
      fallbackEl = null
      pendingFit = null
      if (addedClass) container.classList.remove("tico-map")
      container.removeAttribute("data-tico-theme")
    },
  }

  if (!supportsWebGL2()) {
    failed = true
    showFallback()
    report(new Error("@tico/maps: WebGL2 is not available, so the map can't be drawn"))
    return instance
  }

  const usesResizeObserver = typeof ResizeObserver !== "undefined" && mapOptions.trackResize !== false
  try {
    if (!state.testing) registerTicoProtocol({ workerUrl })
    map = new classes.Map({
      dragRotate: rotation,
      pitchWithRotate: rotation,
      touchPitch: rotation,
      ...mapOptions,
      // We watch the container ourselves (below) so deferred fits run right after each resize.
      trackResize: usesResizeObserver ? false : mapOptions.trackResize,
      container,
      style: styleUrl,
      attributionControl: attributionControl === false ? false : { compact: true, ...attributionControl },
    })
  } catch (err) {
    failed = true
    map = null
    showFallback()
    report(err)
    return instance
  }

  const created = map
  counted = true
  state.liveMaps += 1
  if (state.liveMaps > LIVE_MAP_WARNING && !state.warnedLiveMaps) {
    state.warnedLiveMaps = true
    console.warn(
      `@tico/maps: ${state.liveMaps} live maps on this page. Call destroy() on maps you no longer show; browsers allow about 16 WebGL contexts.`,
    )
  }

  if (!rotation) {
    created.touchZoomRotate?.disableRotation()
    created.keyboard?.disableRotation()
  }
  if (navigation) {
    created.addControl(
      new classes.NavigationControl({ showCompass: rotation }),
      navigation === true ? "top-left" : navigation,
    )
  }
  if (attributionControl !== false) cleanups.push(keepAttributionCollapsed(container))

  created.on("style.load", () => {
    if (map !== created) return
    // The first style is pure basemap; after a theme swap, transformStyle already recorded it.
    if (!baseFromSwap) base = basemapIds(created.getStyle())
    baseFromSwap = false
    styleLoaded = true
    const waiters = [...styleWaiters]
    styleWaiters.clear()
    for (const waiter of waiters) waiter(created)
  })

  created.on("styleimagemissing", (e: { id: string }) => {
    if (!created.hasImage(e.id)) created.addImage(e.id, EMPTY_IMAGE)
  })

  // An error listener replaces MapLibre's default console.error, so `report` logs instead.
  created.on("error", (e: MapLibreErrorEvent & { sourceId?: string; tile?: unknown }) => {
    if (map !== created) return
    const { sourceId, tile } = e
    // A style that fails to load (fetch, parse, validation), or a basemap source (not a single
    // tile) that fails, leaves no basemap. Everything else (one tile, an app source) is reported only.
    const fatal = sourceId == null ? !styleLoaded : base.sources.has(sourceId) && tile == null
    if (fatal) fail(e.error ?? e)
    else report(e.error ?? e)
  })

  const flushFit = () => {
    if (!pendingFit || map !== created) return
    if (container.clientWidth === 0 || container.clientHeight === 0) return
    const { bounds, options: fitOptions } = pendingFit
    pendingFit = null
    created.fitBounds(bounds, { animate: false, ...fitOptions })
  }
  created.on("resize", flushFit)

  if (usesResizeObserver) {
    let lastWidth = -1
    let lastHeight = -1
    const observer = new ResizeObserver(() => {
      if (map !== created) return
      const { clientWidth, clientHeight } = container
      if (clientWidth === lastWidth && clientHeight === lastHeight) return
      lastWidth = clientWidth
      lastHeight = clientHeight
      created.resize()
    })
    observer.observe(container)
    cleanups.push(() => observer.disconnect())
  }

  return instance
}
