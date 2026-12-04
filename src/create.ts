import type {
  ControlPosition,
  ErrorEvent as MapLibreErrorEvent,
  FitBoundsOptions,
  LngLatBoundsLike,
  Map as MapLibreMap,
  MapOptions,
  StyleSpecification,
} from "maplibre-gl"
import { keepAttributionCollapsed } from "./attribution"
import { mapLibreModule } from "./maplibre"
import { registerTicoProtocol } from "./protocol"
import { ticoGlobal, type TicoMapLibreClasses } from "./state"
import {
  darkSchemeQuery,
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
   * A change made while a style is still loading replaces it at once. A theme style that fails goes
   * back to the last style that loaded (a copy kept in memory, overlays included) and reports the error.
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

/** A theme style we asked MapLibre to load. */
interface StyleRequest {
  url: string
  resolved: TicoResolvedTheme
  /** A rollback: the last loaded style itself, overlays included, so going back needs no request. */
  json?: CarriedStyle
}

/** A loaded style and its basemap ids, so a swap can tell the app's sources and layers apart. */
interface CarriedStyle {
  style: StyleSpecification
  base: BasemapIds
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

/**
 * A deep copy of a style's plain JSON. Anything else (a canvas source's live `<canvas>`, say) is
 * kept as is: `structuredClone` would throw on it.
 */
function copyStyle<T>(value: T): T {
  if (Array.isArray(value)) return value.map(copyStyle) as T
  if (value && typeof value === "object") {
    const proto = Object.getPrototypeOf(value)
    if (proto !== Object.prototype && proto !== null) return value
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copyStyle(item)])) as T
  }
  return value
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
  const classes = ticoMapLibre()
  const state = ticoGlobal()

  let theme: TicoMapTheme = initialTheme
  let resolved: TicoResolvedTheme = resolveTheme(theme)
  // ticoMapStyleUrl() normalizes the base URL itself (normalizing twice would turn "/" into the default host).
  let styleUrl = ticoMapStyleUrl(resolved, baseUrlOption)
  let map: MapLibreMap | null = null
  let failed = false
  let destroyed = false
  let counted = false
  let styleLoaded = false
  /** The theme style we asked MapLibre to load and that hasn't loaded yet, if any. */
  let loading: StyleRequest | null = null
  /** The request whose style MapLibre has just built (its `style.load` comes right after). */
  let built: StyleRequest | null = null
  /** The theme of the last style that loaded, once one has: a failed swap rolls back to it. */
  let lastGood: StyleRequest | null = null
  /** Counts styles starting to load, ours or the app's, so a rollback can tell one has started. */
  let styleStarts = 0
  /** True while we call `setStyle()`: a theme chosen from its `styledataloading` waits for it. */
  let settingStyle = false
  let deferred: StyleRequest | null = null
  /**
   * The app's sources and layers to carry into the next style: taken from the last style that
   * loaded, before the first swap of a run of swaps, so a swap that replaces a style still loading
   * (or one that failed) keeps them too. Dropped once a theme style loads.
   */
  let carried: CarriedStyle | null = null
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

  /**
   * Loads a theme style. A newer choice replaces a style still loading at once, so a style request
   * that hangs (never loads, never fails) can't hold later choices back.
   */
  const loadStyle = (target: MapLibreMap, request: StyleRequest) => {
    // setStyle() fires `styledataloading` before MapLibre can abort the request it starts, so a
    // theme chosen from that event loads once this call is done, and then replaces this one.
    if (settingStyle) {
      deferred = request
      return
    }
    if (styleLoaded) carried = { style: target.getStyle(), base }
    // Not loaded after an earlier load began: ours still loading or failed, or the app's own.
    const replacing = !styleLoaded && (loading != null || lastGood != null)
    styleLoaded = false
    loading = request
    settingStyle = true
    try {
      if (request.json) {
        // The saved style needs no request and no transform, and it already loaded once, so it
        // skips validation (MapLibre 5 rejects source types an app registered at runtime). Without
        // a transform it replaces whatever is loading at once.
        target.setStyle(copyStyle(request.json.style), { diff: false, transformStyle: undefined, validate: false })
        built = request
        base = request.json.base
      } else {
        const snapshot = carried
        // MapLibre runs a transformed swap only once the current style has loaded, and a style
        // that hangs or failed never does. An empty placeholder style replaces it at once (no
        // transform, so nothing waits) and loads on the next frame; the real swap then runs right
        // behind it, and the map never hears the placeholder's own `style.load`.
        if (replacing) {
          target.setStyle({ version: 8, sources: {}, layers: [] }, { diff: false, transformStyle: undefined })
          // A `styledataloading` listener may have destroyed the map.
          if (map !== target) return
        }
        // A full rebuild (not a diff) always ends in `style.load`, on MapLibre 5 and 6 alike, so
        // whenStyleReady() and the error rules below never wait on a diff that changed nothing.
        target.setStyle(request.url, {
          diff: false,
          // The app's overlays come from our own snapshot, not MapLibre's `previous` (the
          // placeholder after a replaced swap). The app's own transform runs first, on every theme
          // style, with a copy, so it can't change the snapshot a rollback uses.
          transformStyle: (_previous, next) => {
            const fetched = userTransform ? userTransform(snapshot ? copyStyle(snapshot.style) : undefined, next) : next
            built = request
            base = basemapIds(fetched)
            return snapshot ? carryOverlays(snapshot.style, fetched, snapshot.base) : fetched
          },
        })
      }
    } finally {
      settingStyle = false
    }
    const next = deferred
    deferred = null
    if (next && map === target) loadStyle(target, next)
  }

  const applyTheme = () => {
    resolved = resolveTheme(theme)
    container.setAttribute("data-tico-theme", resolved)
    const url = ticoMapStyleUrl(resolved, baseUrlOption)
    if (url === styleUrl) return
    styleUrl = url
    if (map) loadStyle(map, { url, resolved })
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
    if (map !== created) return
    styleLoaded = false
    styleStarts += 1
    // A style built before this one started is no longer the one that loads next.
    built = null
  })

  created.on("style.load", () => {
    if (map !== created) return
    const done = built
    built = null
    if (done && done !== loading && done.url !== styleUrl) {
      // A theme swap that was replaced still ran (MapLibre had queued it behind another style):
      // go on to the theme chosen since, carrying the overlays this style brought along.
      styleLoaded = true
      loadStyle(created, { url: styleUrl, resolved })
      return
    }
    // Ours loaded, or a style the app set itself (which counts as the one to roll back to).
    lastGood = done && done === loading ? loading : { url: styleUrl, resolved }
    loading = null
    carried = null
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
    const styleFailed = sourceId == null && !styleLoaded
    const fatal = styleFailed || (sourceId != null && base.sources.has(sourceId) && tile == null)
    if (!fatal) {
      report(e.error ?? e)
      return
    }
    if (styleFailed && loading && !loading.json && lastGood && carried) {
      // A theme swap failed: go back to the last style that loaded, from the copy taken before the
      // swap (overlays included, no request), and keep the map. The theme asked for stays, so
      // asking for it again retries it.
      const failedLoad = loading
      const starts = styleStarts
      const back = { url: lastGood.url, resolved: lastGood.resolved, json: carried }
      report(e.error ?? e)
      // onError may have destroyed the map, chosen another theme or set a style of its own.
      if (map !== created || loading !== failedLoad || styleStarts !== starts) return
      styleUrl = back.url
      resolved = back.resolved
      container.setAttribute("data-tico-theme", resolved)
      loadStyle(created, back)
      return
    }
    fail(e.error ?? e)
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

  loadStyle(created, { url: styleUrl, resolved })
  return instance
}
