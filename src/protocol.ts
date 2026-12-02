import type { AddProtocolAction } from "maplibre-gl"
import { PMTiles, Protocol, ResolvedValueCache } from "pmtiles"
import { mapLibreModule } from "./maplibre"
import { RangeKeyedSource } from "./range-source"
import { ticoGlobal } from "./state"

/** The pattern pmtiles' protocol parses tile URLs with: `pmtiles://<archive>/<z>/<x>/<y>`. */
const PMTILES_TILE_URL = /^pmtiles:\/\/(.+)\/(\d+)\/(\d+)\/(\d+)/

let lastWorkerUrl: string | undefined

/**
 * Registers the `pmtiles://` protocol with MapLibre, once per page, reading every archive through
 * a {@link RangeKeyedSource}. `createTicoMap()` calls this for you; call it yourself only when you
 * build a `maplibregl.Map` by hand. Returns true the first time it registers.
 *
 * `workerUrl` points MapLibre 6+ at its worker file once bundled (see the README for your bundler).
 */
export function registerTicoProtocol(options: { workerUrl?: string } = {}): boolean {
  const { addProtocol, setWorkerUrl } = mapLibreModule()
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
    // ResolvedValueCache keeps only successful header/directory reads, so one failed read (a 503,
    // a dropped connection) is retried next time instead of poisoning the archive for the page.
    // Identical reads still share one fetch inside RangeKeyedSource.
    if (archiveUrl && !protocol.get(archiveUrl)) {
      protocol.add(new PMTiles(new RangeKeyedSource(archiveUrl), new ResolvedValueCache()))
    }
    // pmtiles types the tile data as `unknown`; MapLibre wants its own response type.
    return protocol.tile(params, abortController) as ReturnType<AddProtocolAction>
  })
  protocols.add(addProtocol)
  return true
}
