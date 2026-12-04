# @ticodev/maps

Free vector maps for the web. No API key, no billing, no usage caps.

`@ticodev/maps` puts a [MapLibre](https://maplibre.org) map on Tico Maps' PMTiles basemap in one call. It comes with:

- light, dark and `auto` themes;
- a quiet folded credit;
- a WebGL2 fallback;
- resize handling and clean teardown;
- a React component;
- test fakes that need no WebGL.

```sh
npm i @ticodev/maps maplibre-gl
```

## Vanilla JS

```ts
import { createTicoMap } from "@ticodev/maps"
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url" // Vite; other bundlers: see Worker
import "maplibre-gl/dist/maplibre-gl.css"
import "@ticodev/maps/styles.css"

const tico = createTicoMap({ container: "map", center: [-122.42, 37.77], zoom: 12, workerUrl })
tico.setTheme("dark") // later: tico.destroy()
```

MapLibre 5 has its worker built in, so you can leave out `workerUrl` there.

`tico.map` is the plain `maplibregl.Map`, so everything in the MapLibre docs works on it.

## React

```tsx
import { TicoMap } from "@ticodev/maps/react"
import "maplibre-gl/dist/maplibre-gl.css"
import "@ticodev/maps/styles.css"

<TicoMap className="h-80" theme={theme} pins={pins} rings={rings} fit workerUrl={workerUrl} />
```

- **Pins** are `{ lng, lat, color?, radius?, text?, label? }`. A pin's label shows on hover, or toggles on tap.
- **Rings** are `{ lng, lat, radiusMeters, color? }`, drawn as dashed great-circle circles.
- **`fit`** fits the view to every pin and ring, waiting until a hidden map has a size.
- **Next.js App Router:** the component is marked `"use client"`, so you can render it from a Server Component.
- Memoize `pins` and `rings`. They redraw when their arrays change.

## Angular (or any framework)

```ts
@Component({ selector: "app-map", template: `<div #map style="height: 320px"></div>` })
export class MapComponent implements AfterViewInit, OnDestroy {
  @ViewChild("map") el!: ElementRef<HTMLDivElement>
  private tico?: TicoMapInstance
  ngAfterViewInit() { this.tico = createTicoMap({ container: this.el.nativeElement, theme: "auto" }) }
  ngOnDestroy() { this.tico?.destroy() }
}
```

Add both stylesheets to `angular.json` → `styles`: `node_modules/maplibre-gl/dist/maplibre-gl.css` and `node_modules/@ticodev/maps/dist/styles.css`.

## Testing (Vitest, Jest, jsdom)

```ts
import { mockTicoMaps } from "@ticodev/maps/testing"

const maps = mockTicoMaps() // beforeEach; maps.restore() in afterEach
render(<JobsMap jobs={jobs} />); await maps.settle()
expect(maps.last()?.markers.map((m) => m.lngLat)).toEqual([[-122.42, 37.77]])
```

- **No module mocking.** While the mock is installed, `createTicoMap()` and `<TicoMap />` build fakes: `FakeMap`, `FakeMarker`, `FakePopup` and `FakeLngLatBounds`. The fakes record markers, popups, sources, layers, styles and `fitBounds` calls.
- **Test the fallback.** `mockTicoMaps({ webgl2: false })` makes the browser look like it has no WebGL2.
- **Jest:** `@ticodev/maps` and `maplibre-gl` 6 are ESM-only. Tests that load them need Jest's ESM mode (`NODE_OPTIONS=--experimental-vm-modules`), or Vitest. The fakes themselves also ship as CommonJS, so `require("@ticodev/maps/testing")` works anywhere.
- **Code that imports `maplibre-gl` directly:** `vi.mock("maplibre-gl", async () => (await import("@ticodev/maps/testing")).maplibreMock())`.
- **Your own markers:** build them with `ticoMapLibre().Marker` so they are faked too.

## API

### `createTicoMap(options): TicoMapInstance`

`options` takes every MapLibre `MapOptions` except `style`, plus the options below.

| Option | Default | |
|---|---|---|
| `container` | required | An element, or its id. Give it a size. |
| `theme` | `"auto"` | `"dark"`, `"light"` or `"auto"`. `auto` follows `prefers-color-scheme` live. |
| `baseUrl` | `https://maps.tico.dev` | Your own mirror, using the same `/styles/{dark,light}.json` layout. `/` means your own site's root. |
| `workerUrl` | none | MapLibre 6+ worker file once bundled. See [Worker](#worker-maplibre-6). |
| `transformStyle` | none | MapLibre's style transform. It runs on every Tico style, including theme swaps. |
| `navigation` | `false` | Zoom buttons. `true` puts them top-left; or pass a position. |
| `rotation` | `false` | Allows rotating and pitching. |
| `fallbackText` | `"Map unavailable"` | Shown when WebGL2 is missing or the basemap fails. `false` shows nothing. |
| `onError` | `console.error` | Gets map errors, and the reason a fallback was shown. |

The returned instance has these members:

| Member | What it does |
|---|---|
| `map` | The `maplibregl.Map`. It is `null` while the fallback shows, and after `destroy()`. |
| `ok` | `false` while the fallback shows. |
| `theme`, `resolvedTheme`, `styleUrl` | The theme you asked for, the theme in use (`dark` or `light`), and the style URL in use. |
| `setTheme(theme)` | Swaps the basemap. Sources and style layers you added are carried into the new style, in the same order. Markers and popups stay. Feature-state, `addImage()` images and custom WebGL layers are not carried; re-add them in `whenStyleReady()`. A `transformStyle` you pass runs on every style. |
| `fitTo(bounds, options?)` | `fitBounds`, deferred until the container has a size. Returns a cancel function for a deferred fit. |
| `whenStyleReady(fn)` | Runs `fn(map)` once the current style has loaded (never after a failure or `destroy()`). Returns a cancel function. |
| `destroy()` | Stops and removes the map, its observers and listeners. Safe to call twice. |

Change themes with `setTheme()` rather than `map.setStyle()`. A theme change made while a style is still loading replaces it at once, so a style request that hangs never holds the newest choice back. If a theme's style fails to load, the map goes back to the last style that loaded, from a copy kept in memory (your sources and layers included, no new request), and reports the error; `theme` keeps the theme you asked for, so asking again retries it. The fallback shows only when no style has loaded yet, or when the basemap archive itself fails.

### Built in

- **`pmtiles://` protocol.** It is registered once per page. Each byte range is fetched at its own URL (`?r=offset-length`), so the browser caches ranges separately and parallel tile reads stop queuing behind each other. Identical reads in flight share one fetch: each caller gets its own copy of the buffer, and the fetch is cancelled only when every caller has aborted. A stale cached range is refetched once, and reads of it meanwhile share that refetch.
- **Credit.** It starts folded to an 18px see-through "i". It stays folded, even when MapLibre tries to reopen it, until the user clicks it. After that it opens and closes as MapLibre's own toggle says, and when a map drag folds it, `<details open>` goes too, so screen readers hear what is drawn.
- **WebGL2 check.** A yes is cached, so a working browser checks once. A no is checked again for each new map, so a page that briefly ran out of WebGL contexts recovers. Without WebGL2, the container shows a quiet panel and nothing throws.
- **Container size.** A `ResizeObserver` keeps the map sized to its container. `fitTo` waits while the container is 0×0, for example in a hidden tab.
- **Missing sprite icons** get a transparent placeholder instead of console warnings.
- **Leak warning.** You get a one-time warning when more than 8 maps are alive on a page. Browsers cap WebGL contexts at about 16.

### Other exports

- `ticoMapStyleUrl(theme, baseUrl?)`
- `supportsWebGL2()`
- `TICO_MAPS_DEFAULT_URL`
- `RangeKeyedSource`
- `registerTicoProtocol({ workerUrl })`, for maps you build with `new maplibregl.Map`
- `keepAttributionCollapsed(container)`
- `geodesicRing([lng, lat], meters)`
- `ticoMapLibre()`
- MapLibre types such as `MapLibreMap`, `LngLatLike` and `StyleSpecification`

## Styles

`@ticodev/maps/styles.css` styles only elements inside `.tico-map`, which `createTicoMap` adds to the container. It follows the map's theme through `data-tico-theme`. It contains:

- the quiet "i" credit, with a 30px tap target;
- support for high-contrast (forced colors) mode;
- the fallback panel.

To keep the "i" clear of app bars:

```css
.jobs-page .tico-map { --tico-attrib-bottom: 64px; --tico-attrib-right: 8px; }
```

## Worker (MapLibre 6+)

MapLibre 6 runs its worker from a separate file. Once your app is bundled, MapLibre can't find that file, so pass its URL as `workerUrl`:

| Bundler | `workerUrl` |
|---|---|
| Vite | `import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url"` |
| Angular | Copy the file with an `assets` glob (`{ "glob": "maplibre-gl-worker.mjs", "input": "node_modules/maplibre-gl/dist", "output": "maplibre" }`), then use `"/maplibre/maplibre-gl-worker.mjs"` |
| Next.js / webpack | Copy `node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs` to `public/` in a `predev`/`prebuild` script, then use `"/maplibre-gl-worker.mjs"` |

MapLibre 5 has its worker built in, so it needs nothing. Under a strict CSP, allow the worker's origin in `worker-src`.

## Map display only

`@ticodev/maps` draws the basemap. Address search, routing and drive-time areas are separate services. Keep using whichever one you already use.

The map data is © OpenStreetMap contributors and Protomaps. The folded credit shows this. Keep it visible.

## Package format

- `@ticodev/maps` and `@ticodev/maps/react` are ESM, like MapLibre 6. They work with MapLibre 5 and 6, with every modern bundler, and in Node 18+ (importing them on the server for SSR is safe).
- `@ticodev/maps/testing` ships ESM and CommonJS.
- TypeScript types cover `moduleResolution` `bundler`, `node16` and `nodenext`, including the CSS import.

## License

MIT
