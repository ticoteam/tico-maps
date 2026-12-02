/** Mean Earth radius in meters (IUGG). */
const EARTH_RADIUS_M = 6_371_008.8

/**
 * A closed ring of `[lng, lat]` points `radiusMeters` from `center` on the sphere (great-circle
 * distance), e.g. a search radius. Longitudes stay continuous around the center, so a ring that
 * crosses the antimeridian draws as one loop.
 */
export function geodesicRing(center: [number, number], radiusMeters: number, segments = 64): [number, number][] {
  const [lng, lat] = center
  const steps = Math.max(3, Math.floor(segments))
  const d = Math.max(0, radiusMeters) / EARTH_RADIUS_M
  const lat1 = (lat * Math.PI) / 180
  const lng1 = (lng * Math.PI) / 180
  const sinLat1 = Math.sin(lat1)
  const cosLat1 = Math.cos(lat1)
  const sinD = Math.sin(d)
  const cosD = Math.cos(d)
  const ring: [number, number][] = []
  for (let i = 0; i < steps; i++) {
    const bearing = (i / steps) * 2 * Math.PI
    const sinLat2 = sinLat1 * cosD + cosLat1 * sinD * Math.cos(bearing)
    const lat2 = Math.asin(Math.max(-1, Math.min(1, sinLat2)))
    const lng2 = lng1 + Math.atan2(Math.sin(bearing) * sinD * cosLat1, cosD - sinLat1 * sinLat2)
    ring.push([(lng2 * 180) / Math.PI, (lat2 * 180) / Math.PI])
  }
  const first = ring[0]!
  ring.push([first[0], first[1]])
  return ring
}

/** A usable `[lng, lat]`: finite, latitude within ±90 and longitude within ±180. */
export function isValidLngLat(lng: number, lat: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
}
