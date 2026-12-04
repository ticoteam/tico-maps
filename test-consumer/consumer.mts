// Type-checks the published entry points the way an app sees them (through package.json exports).
import "@ticodev/maps/styles.css"
import { createTicoMap, ticoMapStyleUrl, supportsWebGL2, TICO_MAPS_DEFAULT_URL, type TicoMapInstance, type MapLibreMap } from "@ticodev/maps"
import { TicoMap, type TicoMapPin } from "@ticodev/maps/react"
import { mockTicoMaps, maplibreMock, type FakeMap } from "@ticodev/maps/testing"

const url: string = ticoMapStyleUrl("dark", TICO_MAPS_DEFAULT_URL)
const ok: boolean = supportsWebGL2()
const make = (el: HTMLElement): TicoMapInstance => createTicoMap({ container: el, theme: "auto", zoom: 3 })
const map: MapLibreMap | null = make(document.body).map
const pin: TicoMapPin = { lng: 0, lat: 0 }
const component: typeof TicoMap = TicoMap
const mock = mockTicoMaps()
const fake: FakeMap | undefined = mock.last()
void [url, ok, map, pin, component, fake, maplibreMock]
