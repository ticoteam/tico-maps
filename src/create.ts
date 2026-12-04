import type {
  ControlPosition,
  ErrorEvent as MapLibreErrorEvent,
  FitBoundsOptions,
  LngLatBoundsLike,
  Map as MapLibreMap,
  MapOptions,
  StyleSpecification,
  TransformStyleFunction,
} from "maplibre-gl"
import { keepAttributionCollapsed } from "./attribution"
import { mapLibreModule } from "./maplibre"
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


/** Above this many live maps on one page we warn once: browsers cap WebGL contexts at about 16. */
const LIVE_MAP_WARNING = 8

/**
 * The MapLibre classes `@ticodev/maps` uses: the real `maplibre-gl` ones, or fakes while
 * `mockTicoMaps()` from `@ticodev/maps/testing` is installed. Build markers and popups with these
 * to keep your own map code testable without WebGL.
 */
export function ticoMapLibre(): TicoMapLibreClasses {
  const testing = ticoGlobal().testing
  if (testing) return testing.classes
  const { Map, Marker, Popup, LngLatBounds, NavigationControl } = mapLibreModule()
  return { Map, Marker, Popup, LngLatBounds, NavigationControl }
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
   * Switches theme. Sources and style layers you added (rings, routes, 3D buildings) are carried
   * into the new style; DOM markers and popups stay as they are. Feature-state, images added with
   * `addImage()` and custom (WebGL) layers are not carried: re-add those in `whenStyleReady()`.
   */
  setTheme(theme: TicoMapTheme): void
  /**
   * `fitBounds`, deferred until the container has a size (hidden tabs, pages not yet shown). A
   * newer `fitTo` replaces a deferred one; the returned function cancels it.
   */
  fitTo(bounds: LngLatBoundsLike, options?: FitBoundsOptions): () => void
  /**
   * Runs `callback` once the current style is loaded (now, if it already is). Returns a cancel.
   * Never runs once the map has failed or been destroyed.
   */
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
  if (!el) throw new Error(`@ticodev/maps: no element with id "${container}"`)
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

const EMPTY_BASE: BasemapIds = { sources: new Set(), layers: new Set() }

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
    transformStyle: userTransform,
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
  /** The style URL we asked MapLibre to load and that hasn't loaded yet, if any. */
  let loadingUrl: string | null = null
  /** A style loaded without our transform (a recovery), so its basemap ids come from the map. */
  let captureBase = false
  /** The sources and layers of the basemap style in use, so a swap can tell them from the app's. */
  let base: BasemapIds = EMPTY_BASE
  let pendingFit: { bounds: LngLatBoundsLike; options?: FitBoundsOptions } | null = null
  let fallbackEl: HTMLElement | null = null
  const styleWaiters = new Set<(map: MapLibreMap) => void>()
  /** Torn down with the map (on failure or destroy). */
  const mapCleanups: (() => void)[] = []
  /** Torn down only on destroy. */
  const instanceCleanups: (() => void)[] = []

  const addedClass = !container.classList.contains("tico-map")
  container.classList.add("tico-map")
  container.setAttribute("data-tico-theme", resolved)

  const report = (error: unknown) => {
    try {
      if (onError) onError(error)
      else console.error(error)
    } catch (err) {
      console.error(err)
    }
  }

  const showFallback = () => {
    if (fallbackText === false || fallbackEl || destroyed) return
    fallbackEl = document.createElement("div")
    fallbackEl.className = "tico-map-fallback"
    fallbackEl.setAttribute("role", "status")
    fallbackEl.textContent = fallbackText
    container.append(fallbackEl)
  }

  const runCleanups = (list: (() => void)[]) => {
    for (const cleanup of list.splice(0).reverse()) {
      try {
        cleanup()
      } catch (err) {
        console.error(err)
      }
    }
  }

  /** Detaches everything tied to the live map, and returns the map for removal. */
  const detachMap = (): MapLibreMap | null => {
    const current = map
    map = null
    styleLoaded = false
    pendingFit = null
    styleWaiters.clear()
    runCleanups(mapCleanups)
    if (counted) {
      counted = false
      state.liveMaps = Math.max(0, state.liveMaps - 1)
    }
    return current
  }

  const removeMap = (target: MapLibreMap | null) => {
    if (!target) return
    try {
      target.stop()
    } catch {
      // Removing is what matters.
    }
    try {
      target.remove()
    } catch (err) {
      console.error(err)
    }
  }

  /** A map that failed: detached at once, removed on the next task. */
  let doomed: MapLibreMap | null = null

  /** No basemap: drop the map (and its focusable controls) and say so, instead of floating pins. */
  const fail = (error: unknown) => {
    if (failed || destroyed) return
    failed = true
    // Removing the map inside its own event handler is unsafe, so it goes on the next task.
    doomed = detachMap()
    setTimeout(() => {
      const target = doomed
      doomed = null
      removeMap(target)
      showFallback()
    }, 0)
    report(error)
  }

  /** Our overlay carry-over, after any transform the app passed in. */
  const swapTransform: TransformStyleFunction = (previous, next) => {
    const fetched = userTransform ? userTransform(previous, next) : next
    const merged = carryOverlays(previous, fetched, base)
    base = basemapIds(fetched)
    return merged
  }

  /**
   * One style load at a time: MapLibre queues a transformed swap behind the style still loading, so
   * a failed in-between style would strand the latest choice. Newer choices wait in `styleUrl`.
   */
  const loadStyle = (target: MapLibreMap, url: string, recovering = false) => {
    styleLoaded = false
    loadingUrl = url
    captureBase = recovering
    // A full rebuild (not a diff) always ends in `style.load`, on MapLibre 5 and 6 alike, so
    // whenStyleReady() and the error rules below never wait on a diff that changed nothing.
    // A recovery skips transforms: MapLibre would queue one behind the failed (never-loading) style.
    target.setStyle(url, recovering ? { diff: false, transformStyle: undefined } : { diff: false, transformStyle: swapTransform })
  }

  const applyTheme = () => {
    resolved = resolveTheme(theme)
    container.setAttribute("data-tico-theme", resolved)
    const url = ticoMapStyleUrl(resolved, baseUrl)
    if (url === styleUrl) return
    styleUrl = url
    // While a style is loading, the newest choice is picked up when it finishes.
    if (map && loadingUrl == null) loadStyle(map, url)
  }

  // `auto` follows the device setting live, until an explicit setTheme().
  const query = darkSchemeQuery()
  const onSchemeChange = () => {
    if (theme === "auto") applyTheme()
  }
  if (query) {
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", onSchemeChange)
      instanceCleanups.push(() => query.removeEventListener("change", onSchemeChange))
    } else if (typeof query.addListener === "function") {
      query.addListener(onSchemeChange)
      instanceCleanups.push(() => query.removeListener(onSchemeChange))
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
      if (!map) return () => {}
      if (container.clientWidth > 0 && container.clientHeight > 0) {
        pendingFit = null
        map.fitBounds(bounds, { animate: false, ...fitOptions })
        return () => {}
      }
      const pending = { bounds, options: fitOptions }
      pendingFit = pending
      return () => {
        if (pendingFit === pending) pendingFit = null
      }
    },
    whenStyleReady(callback) {
      if (!map) return () => {}
      if (styleLoaded) {
        callback(map)
        return () => {}
      }
      styleWaiters.add(callback)
      return () => {
        styleWaiters.delete(callback)
      }
    },
    destroy() {
      if (destroyed) return
      destroyed = true
      runCleanups(instanceCleanups)
      const target = detachMap()
      removeMap(target)
      removeMap(doomed)
      doomed = null
      fallbackEl?.remove()
      fallbackEl = null
      if (addedClass) container.classList.remove("tico-map")
      container.removeAttribute("data-tico-theme")
    },
  }

  if (!supportsWebGL2()) {
    failed = true
    showFallback()
    report(new Error("@ticodev/maps: WebGL2 is not available, so the map can't be drawn"))
    return instance
  }

  const usesResizeObserver = typeof ResizeObserver !== "undefined" && mapOptions.trackResize !== false
  const compact = attributionControl !== false && attributionControl?.compact !== false
  let created: MapLibreMap
  try {
    if (!state.testing) registerTicoProtocol({ workerUrl })
    // An explicit `undefined` (e.g. an unset React prop) must not replace MapLibre's defaults.
    const given = Object.fromEntries(Object.entries(mapOptions).filter(([, value]) => value !== undefined))
    created = new classes.Map({
      dragRotate: rotation,
      pitchWithRotate: rotation,
      touchPitch: rotation,
      ...given,
      // We watch the container ourselves (below) so deferred fits run right after each resize.
      trackResize: usesResizeObserver ? false : mapOptions.trackResize,
      container,
      // The style is set below, through the same transform every theme swap uses.
      attributionControl: attributionControl === false ? false : { compact: true, ...attributionControl },
      // MapLibre applies this to a `map.setStyle()` the app calls itself, as it would without us.
      transformStyle: userTransform,
    })
  } catch (err) {
    failed = true
    showFallback()
    report(err)
    return instance
  }

  map = created
  counted = true
  state.liveMaps += 1
  if (state.liveMaps > LIVE_MAP_WARNING && !state.warnedLiveMaps) {
    state.warnedLiveMaps = true
    console.warn(
      `@ticodev/maps: ${state.liveMaps} live maps on this page. Call destroy() on maps you no longer show; browsers allow about 16 WebGL contexts.`,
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
  if (compact) mapCleanups.push(keepAttributionCollapsed(container))

  // Any style starting to load (ours, or a `map.setStyle()` the app calls) makes readiness wait.
  created.on("styledataloading", () => {
    if (map === created) styleLoaded = false
  })

  created.on("style.load", () => {
    if (map !== created) return
    if (captureBase) base = basemapIds(created.getStyle())
    captureBase = false
    const loaded = loadingUrl
    loadingUrl = null
    // The theme changed while this style loaded: go straight on to the newest one.
    if (loaded != null && loaded !== styleUrl) {
      loadStyle(created, styleUrl)
      return
    }
    styleLoaded = true
    for (const waiter of [...styleWaiters]) {
      // A waiter may destroy the map, start another style, or cancel a later waiter.
      if (map !== created || !styleLoaded) break
      if (!styleWaiters.delete(waiter)) continue
      try {
        waiter(created)
      } catch (err) {
        report(err)
      }
    }
  })

  created.on("styleimagemissing", (e: { id: string }) => {
    if (map === created && !created.hasImage(e.id)) created.addImage(e.id, EMPTY_IMAGE)
  })

  // An error listener replaces MapLibre's default console.error, so `report` logs instead.
  created.on("error", (e: MapLibreErrorEvent & { sourceId?: string; tile?: unknown }) => {
    if (map !== created) return
    const { sourceId, tile } = e
    // A style that fails to load (fetch, parse, validation), or a basemap source (not a single
    // tile) that fails, leaves no basemap. Everything else (one tile, an app source) is reported only.
    const fatal = sourceId == null ? !styleLoaded : base.sources.has(sourceId) && tile == null
    if (fatal && loadingUrl != null && loadingUrl !== styleUrl) {
      // A style the user has already moved on from failed: load their latest choice instead.
      report(e.error ?? e)
      loadStyle(created, styleUrl, true)
      return
    }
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
    mapCleanups.push(() => observer.disconnect())
  }

  loadStyle(created, styleUrl)
  return instance
}
