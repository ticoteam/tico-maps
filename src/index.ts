export { createTicoMap, ticoMapLibre, carryOverlays, type TicoMapInstance, type TicoMapOptions } from "./create"
export { TICO_MAPS_DEFAULT_URL, ticoMapStyleUrl, resolveTheme, type TicoMapTheme, type TicoResolvedTheme } from "./style"
export { supportsWebGL2 } from "./webgl"
export { RangeKeyedSource } from "./range-source"
export { registerTicoProtocol } from "./protocol"
export { keepAttributionCollapsed } from "./attribution"
export { geodesicRing, isValidLngLat } from "./geo"
export type { TicoMapLibreClasses } from "./state"

export type {
  ControlPosition,
  FitBoundsOptions,
  GeoJSONSource,
  LngLatBoundsLike,
  LngLatLike,
  Map as MapLibreMap,
  MapOptions,
  Marker,
  MarkerOptions,
  Popup,
  PopupOptions,
  StyleSpecification,
} from "maplibre-gl"
