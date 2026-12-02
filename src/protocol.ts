import { addProtocol, setWorkerUrl, type AddProtocolAction } from "maplibre-gl"
import { PMTiles, Protocol } from "pmtiles"
import { RangeKeyedSource } from "./range-source"
import { ticoGlobal } from "./state"

/** The pattern pmtiles' protocol parses tile URLs with: `pmtiles://<archive>/<z>/<x>/<y>`. */
const PMTILES_TILE_URL = /^pmtiles:\/\/(.+)\/(\d+)\/(\d+)\/(\d+)$/

let lastWorkerUrl: string | undefined

/**
 * Registers the `pmtiles://` protocol with MapLibre, once per page, reading every archive through
 * a {@link RangeKeyedSource}. `createTicoMap()` calls this for you; call it yourself only when you
 * build a `maplibregl.Map` by hand. Returns true the first time it registers.
 *
 * `workerUrl` points MapLibre 6+ at its worker file once bundled (see the README for your bundler).
 */
export function registerTicoProtocol(options: { workerUrl?: string } = {}): boolean {
  if (options.workerUrl && options.workerUrl !== lastWorkerUrl) {
    setWorkerUrl(options.workerUrl)
    lastWorkerUrl = options.workerUrl
  }
  const { protocols } = ticoGlobal()
  if (protocols.has(addProtocol)) return false
  const protocol = new Protocol()
  addProtocol("pmtiles", (params, abortController) => {
    // Register the archive before pmtiles would create a plain one: on its TileJSON request
    // (`pmtiles://<archive>`), or on a tile if a style lists `pmtiles://<archive>/{z}/{x}/{y}` inline.
    const archiveUrl =
      params.type === "json" ? params.url.slice("pmtiles://".length) : PMTILES_TILE_URL.exec(params.url)?.[1]
    if (archiveUrl && !protocol.get(archiveUrl)) protocol.add(new PMTiles(new RangeKeyedSource(archiveUrl)))
    // pmtiles types the tile data as `unknown`; MapLibre wants its own response type.
    return protocol.tile(params, abortController) as ReturnType<AddProtocolAction>
  })
  protocols.add(addProtocol)
  return true
}
