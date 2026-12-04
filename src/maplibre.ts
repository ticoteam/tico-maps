import * as namespace from "maplibre-gl"

type MapLibreModule = typeof namespace

const DEFAULT_KEY = "default"
const hasMap = (value: unknown): value is MapLibreModule =>
  value != null && typeof (value as { Map?: unknown }).Map === "function"

/**
 * The `maplibre-gl` module, whichever way it was loaded. Bundlers and MapLibre 6 (ESM) put the
 * named exports on the namespace. MapLibre 5 ships a UMD build: Node's ESM loader exposes it as
 * `default`, or (in a `"type": "module"` package, where it runs as ESM) only as the
 * `globalThis.maplibregl` global it sets.
 */
export function mapLibreModule(): MapLibreModule {
  const loose = namespace as unknown as Record<string, unknown>
  if (hasMap(loose)) return loose
  const fallback = loose[DEFAULT_KEY]
  if (hasMap(fallback)) return fallback
  const global = (globalThis as { maplibregl?: unknown }).maplibregl
  if (hasMap(global)) return global
  throw new Error("@ticodev/maps: could not load maplibre-gl (install maplibre-gl 5 or newer)")
}
