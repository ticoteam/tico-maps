import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react"
import type { ControlPosition, GeoJSONSource, LngLatLike, Map as MapLibreMap, MapOptions } from "maplibre-gl"
import {
  createTicoMap,
  geodesicRing,
  isValidLngLat,
  ticoMapLibre,
  type TicoMapInstance,
  type TicoMapTheme,
} from "@ticodev/maps"

/** A filled circle on the map. Labels show on mouse hover, or toggle on a tap. */
export interface TicoMapPin {
  lng: number
  lat: number
  /** Fill color (default `#2563eb`). */
  color?: string
  /** Circle radius in px (default 8). */
  radius?: number
  /** Fill opacity, 0–1 (default 1). */
  fillOpacity?: number
  /** Ring around the circle (default 2px white). */
  outline?: { color: string; width: number }
  /** Short text inside the circle, e.g. its number. */
  text?: string
  textColor?: string
  /** Popup content. Strings are set as plain text. */
  label?: string | HTMLElement
}

/** A dashed circle of a real-world radius (great-circle distance), e.g. a search radius. */
export interface TicoMapRing {
  lng: number
  lat: number
  radiusMeters: number
  /** Line color (default `#2563eb`). */
  color?: string
  /** Line width in px (default 1). */
  width?: number
}

export interface TicoMapProps {
  /** Starting view, `[lng, lat]`. Read once, when the map is created (default: the first pin). */
  center?: [number, number]
  /** Starting zoom. Read once (default 12 with a center or pin, else 1). */
  zoom?: number
  minZoom?: number
  maxZoom?: number
  /** `auto` (default) follows `prefers-color-scheme`. Changing it keeps pins and rings. */
  theme?: TicoMapTheme
  pins?: TicoMapPin[]
  rings?: TicoMapRing[]
  /** Fit the view to every pin and ring each time they change. `true` = 40px padding, max zoom 15. */
  fit?: boolean | { padding?: number; maxZoom?: number }
  /** Zoom buttons. `true` puts them top-left. */
  navigation?: boolean | ControlPosition
  /** Your own host with the same style layout. Changing it recreates the map. */
  baseUrl?: string
  /** MapLibre 6+ worker URL once bundled (see README). Changing it recreates the map. */
  workerUrl?: string
  /** Extra MapLibre options, read once. */
  mapOptions?: Partial<Omit<MapOptions, "container" | "style">>
  fallbackText?: string | false
  className?: string
  style?: CSSProperties
  id?: string
  "aria-label"?: string
  /** The map instance once created (also when the fallback shows: then `map` is null). */
  onReady?: (tico: TicoMapInstance) => void
  onError?: (error: unknown) => void
}

const DEFAULT_COLOR = "#2563eb"
const RING_ID = "tico-map-rings"
const DEFAULT_FIT = { padding: 40, maxZoom: 15 }
const FILL: CSSProperties = { position: "absolute", inset: 0 }

/** `[lng, lat]` from any MapLibre `LngLatLike` form. */
function toLngLat(value: LngLatLike | undefined): [number, number] | undefined {
  if (value == null) return undefined
  if (Array.isArray(value)) return [value[0], value[1]]
  if ("lng" in value) return [value.lng, value.lat]
  return [value.lon, value.lat]
}

function labelText(label: TicoMapPin["label"]): string {
  if (label == null) return ""
  if (typeof label === "string") return label
  // Multi-line labels read as separate phrases ("Sample Pro, 0.7 mi away").
  const lines = Array.from(label.children, (line) => line.textContent?.trim() ?? "").filter(Boolean)
  return lines.length > 0 ? lines.join(", ") : (label.textContent ?? "")
}

function pinElement(pin: TicoMapPin): HTMLDivElement {
  const el = document.createElement("div")
  const radius = pin.radius ?? 8
  const color = pin.color ?? DEFAULT_COLOR
  const outline = pin.outline ?? { color: "#fff", width: 2 }
  const opacity = Math.round(Math.max(0, Math.min(1, pin.fillOpacity ?? 1)) * 100)
  el.className = "tico-map-pin"
  Object.assign(el.style, {
    width: `${radius * 2}px`,
    height: `${radius * 2}px`,
    borderRadius: "50%",
    boxSizing: "border-box",
    background: opacity >= 100 ? color : `color-mix(in srgb, ${color} ${opacity}%, transparent)`,
    border: `${outline.width}px solid ${outline.color}`,
    cursor: pin.label ? "pointer" : "default",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: pin.textColor ?? "#fff",
    fontSize: "10px",
    fontWeight: "600",
    lineHeight: "1",
  } satisfies Partial<CSSStyleDeclaration>)
  if (pin.text) el.textContent = pin.text
  const name = labelText(pin.label) || pin.text
  if (name) el.setAttribute("aria-label", name)
  return el
}

function popupContent(label: string | HTMLElement): HTMLElement {
  const wrap = document.createElement("div")
  wrap.className = "tico-map-popup"
  if (typeof label === "string") wrap.textContent = label
  else wrap.append(label)
  return wrap
}

type RingData = Exclude<Parameters<GeoJSONSource["setData"]>[0], string>

function ringData(rings: TicoMapRing[]): RingData {
  return {
    type: "FeatureCollection",
    features: rings.map((ring) => ({
      type: "Feature" as const,
      properties: { color: ring.color ?? DEFAULT_COLOR, width: ring.width ?? 1 },
      geometry: { type: "LineString" as const, coordinates: geodesicRing([ring.lng, ring.lat], ring.radiusMeters) },
    })),
  }
}

function upsertRings(map: MapLibreMap, rings: TicoMapRing[]): void {
  const data = ringData(rings)
  const source = map.getSource(RING_ID) as GeoJSONSource | undefined
  if (source) source.setData(data)
  else if (rings.length > 0) map.addSource(RING_ID, { type: "geojson", data })
  else return
  // A style diff can drop the layer and keep its source.
  if (map.getLayer(RING_ID)) return
  map.addLayer({
    id: RING_ID,
    type: "line",
    source: RING_ID,
    paint: { "line-color": ["get", "color"], "line-width": ["get", "width"], "line-dasharray": [4, 4] },
  })
}

/**
 * A Tico Maps map (no API key) with circle pins and geodesic rings. The map is created once per
 * mount; pins and rings redraw (and the view refits) when their arrays change, so memoize them.
 * Give it a size with `className` or `style`; the map fills that frame.
 */
export function TicoMap(props: TicoMapProps) {
  const { pins: allPins, rings: allRings, theme = "auto", fit, baseUrl, workerUrl, className, style, id } = props
  const containerRef = useRef<HTMLDivElement>(null)
  const [tico, setTico] = useState<TicoMapInstance | null>(null)
  const pins = useMemo(() => (allPins ?? []).filter((p) => isValidLngLat(p.lng, p.lat)), [allPins])
  const rings = useMemo(
    () => (allRings ?? []).filter((r) => isValidLngLat(r.lng, r.lat) && Number.isFinite(r.radiusMeters)),
    [allRings],
  )
  // Read once, when the map is created.
  const initial = useRef(props)
  initial.current = props
  const firstPins = useRef(pins)
  const themeRef = useRef(theme)
  themeRef.current = theme

  const fitPadding = fit ? (fit === true ? DEFAULT_FIT.padding : (fit.padding ?? DEFAULT_FIT.padding)) : null
  const fitMaxZoom = fit ? (fit === true ? DEFAULT_FIT.maxZoom : (fit.maxZoom ?? DEFAULT_FIT.maxZoom)) : null

  useEffect(() => {
    tico?.setTheme(theme)
  }, [tico, theme])

  // Pins, plus fitting the view to everything drawn.
  useEffect(() => {
    const map = tico?.map
    if (!tico || !map) return
    const { Marker, Popup, LngLatBounds } = ticoMapLibre()
    const placed = pins.map((pin) => {
      const el = pinElement(pin)
      const popup = pin.label
        ? new Popup({ closeButton: false, closeOnClick: false, offset: (pin.radius ?? 8) + 4, maxWidth: "280px" })
            .setLngLat([pin.lng, pin.lat])
            .setDOMContent(popupContent(pin.label))
        : null
      if (popup) {
        let lastPointerType = "mouse"
        el.addEventListener("pointerdown", (e) => {
          lastPointerType = e.pointerType
        })
        el.addEventListener("pointerenter", (e) => {
          if (e.pointerType === "mouse") popup.addTo(map)
        })
        el.addEventListener("pointerleave", (e) => {
          if (e.pointerType === "mouse") popup.remove()
        })
        el.addEventListener("click", () => {
          if (lastPointerType === "mouse") return
          if (popup.isOpen()) popup.remove()
          else popup.addTo(map)
        })
      }
      const marker = new Marker({ element: el }).setLngLat([pin.lng, pin.lat]).addTo(map)
      return { el, popup, marker }
    })

    // A tap anywhere else on the map closes a tapped-open label.
    const closeOthers = (e: { originalEvent?: Event }) => {
      const target = e.originalEvent?.target
      for (const { el, popup } of placed) {
        if (popup && !(target instanceof Node && el.contains(target))) popup.remove()
      }
    }
    map.on("click", closeOthers)

    let cancelFit = () => {}
    if (fitPadding != null && fitMaxZoom != null) {
      const bounds = new LngLatBounds()
      for (const pin of pins) bounds.extend([pin.lng, pin.lat])
      for (const ring of rings) {
        for (const point of geodesicRing([ring.lng, ring.lat], ring.radiusMeters, 32)) bounds.extend(point)
      }
      if (!bounds.isEmpty()) cancelFit = tico.fitTo(bounds, { padding: fitPadding, maxZoom: fitMaxZoom })
    }

    return () => {
      // A fit still waiting for a hidden map to get a size belongs to these pins only.
      cancelFit()
      map.off("click", closeOthers)
      for (const { popup, marker } of placed) {
        popup?.remove()
        marker.remove()
      }
    }
  }, [tico, pins, rings, fitPadding, fitMaxZoom])

  // Rings need the style loaded before a source can be added. Theme swaps carry them over; they
  // are drawn again after every later style too (a swap that rolled back, or the app's own
  // `map.setStyle()`, a diff included), so a style that arrives without them never leaves them out.
  useEffect(() => {
    const map = tico?.map
    if (!tico || !map) return
    const draw = (loaded: MapLibreMap) => upsertRings(loaded, rings)
    let cancel = tico.whenStyleReady(draw)
    // Registered after createTicoMap's own listener, so readiness is already up to date here.
    const redraw = () => {
      cancel()
      cancel = tico.whenStyleReady(draw)
    }
    map.on("style.load", redraw)
    return () => {
      cancel()
      map.off("style.load", redraw)
    }
  }, [tico, rings])

  // Create the map. Declared last so, on unmount, the effects above clean up before it is removed.
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const p = initial.current
    const extra = p.mapOptions ?? {}
    const first = firstPins.current[0]
    // Top-level props win, then mapOptions, then the first pin / a world view.
    const given = toLngLat(p.center ?? extra.center)
    const center: [number, number] | undefined =
      given && isValidLngLat(given[0], given[1]) ? given : first ? [first.lng, first.lat] : undefined
    const defined = <T,>(value: T | undefined, fallback: T | undefined) => (value === undefined ? fallback : value)
    const instance = createTicoMap({
      ...extra,
      container,
      theme: themeRef.current,
      baseUrl,
      workerUrl,
      center: center ?? [0, 20],
      zoom: defined(p.zoom, extra.zoom) ?? (center ? 12 : 1),
      minZoom: defined(p.minZoom, extra.minZoom),
      maxZoom: defined(p.maxZoom, extra.maxZoom),
      navigation: p.navigation,
      fallbackText: p.fallbackText,
      onError: (err) => (initial.current.onError ? initial.current.onError(err) : console.error(err)),
    })
    setTico(instance)
    p.onReady?.(instance)
    return () => {
      instance.destroy()
      setTico(null)
    }
  }, [baseUrl, workerUrl])

  // MapLibre adds its own classes to the map container, so React styles an outer frame and never
  // re-renders the inner container's className.
  return (
    <div id={id} className={className} style={{ position: "relative", ...style }}>
      <div ref={containerRef} className="tico-map" style={FILL} aria-label={props["aria-label"]} />
    </div>
  )
}

export type { TicoMapInstance, TicoMapTheme } from "@ticodev/maps"
