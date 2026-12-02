import { describe, expect, it } from "vitest"
import { geodesicRing, isValidLngLat } from "../src/geo"

/** Haversine distance in meters. */
function distance([lng1, lat1]: [number, number], [lng2, lat2]: [number, number]) {
  const r = 6_371_008.8
  const toRad = Math.PI / 180
  const dLat = (lat2 - lat1) * toRad
  const dLng = (lng2 - lng1) * toRad
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLng / 2) ** 2
  return 2 * r * Math.asin(Math.sqrt(a))
}

describe("geodesicRing", () => {
  it("is a closed ring whose every point is radiusMeters from the center", () => {
    const center: [number, number] = [-122.42, 37.77]
    const ring = geodesicRing(center, 5000, 48)
    expect(ring).toHaveLength(49)
    expect(ring[48]).toEqual(ring[0])
    for (const point of ring) expect(distance(center, point)).toBeCloseTo(5000, 3)
  })

  it("stays continuous across the antimeridian", () => {
    const ring = geodesicRing([179.99, 0], 10_000)
    expect(Math.max(...ring.map((p) => p[0]))).toBeGreaterThan(180)
  })
})

describe("isValidLngLat", () => {
  it("rejects out-of-range and non-finite points", () => {
    expect(isValidLngLat(-122, 37)).toBe(true)
    expect(isValidLngLat(0, 91)).toBe(false)
    expect(isValidLngLat(181, 0)).toBe(false)
    expect(isValidLngLat(Number.NaN, 0)).toBe(false)
  })
})
