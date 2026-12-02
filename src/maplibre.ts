import * as namespace from "maplibre-gl"

type MapLibreModule = typeof namespace

// Under bundlers and in MapLibre 6 (ESM) the named exports are on the namespace. MapLibre 5 ships a
// UMD build, so Node's native ESM loader (SSR) only exposes it as `default`.
const DEFAULT_KEY = "default"
const loose = namespace as unknown as Record<string, unknown>

/** The `maplibre-gl` module, whichever way it was loaded. */
export const maplibre: MapLibreModule = (
  typeof loose.Map === "function" ? namespace : loose[DEFAULT_KEY]
) as MapLibreModule
