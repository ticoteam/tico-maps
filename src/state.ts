import type { LngLatBounds, Map as MapLibreMap, Marker, NavigationControl, Popup } from "maplibre-gl"

/** The MapLibre classes `@ticodev/maps` builds with: the real ones, or fakes under `mockTicoMaps()`. */
export interface TicoMapLibreClasses {
  Map: typeof MapLibreMap
  Marker: typeof Marker
  Popup: typeof Popup
  LngLatBounds: typeof LngLatBounds
  NavigationControl: typeof NavigationControl
}

/** Installed on `globalThis` by `@ticodev/maps/testing`. */
export interface TicoTestingHook {
  classes: TicoMapLibreClasses
  webgl2: boolean
}

interface TicoGlobal {
  /** `addProtocol` functions (one per MapLibre copy) that already have `pmtiles://`. */
  protocols: WeakSet<object>
  liveMaps: number
  warnedLiveMaps: boolean
  testing?: TicoTestingHook
}

/** Shared through `Symbol.for`, so ESM and CJS copies of the package (and the test helper) agree. */
export const TICO_GLOBAL_KEY = Symbol.for("@ticodev/maps")

export function ticoGlobal(): TicoGlobal {
  const g = globalThis as unknown as Record<symbol, TicoGlobal | undefined>
  let state = g[TICO_GLOBAL_KEY]
  if (!state) {
    state = { protocols: new WeakSet(), liveMaps: 0, warnedLiveMaps: false }
    g[TICO_GLOBAL_KEY] = state
  }
  return state
}
