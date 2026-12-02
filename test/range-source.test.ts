import { afterEach, describe, expect, it, vi } from "vitest"
import { RangeKeyedSource } from "../src/range-source"
import { deferredFetch } from "./helpers"

const ARCHIVE = "https://tiles.example/planet.pmtiles"

afterEach(() => vi.unstubAllGlobals())

describe("RangeKeyedSource", () => {
  it("keys each range by its own URL and keeps the archive URL as the key", async () => {
    const { calls } = deferredFetch()
    const source = new RangeKeyedSource(ARCHIVE)
    const read = source.getBytes(100, 50)
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    expect(calls[0]!.url).toBe(`${ARCHIVE}?r=100-50`)
    expect(source.getKey()).toBe(ARCHIVE)
    calls[0]!.respond([1, 2, 3])
    expect(new Uint8Array((await read).data)).toEqual(new Uint8Array([1, 2, 3]))
  })

  it("puts the range key in the query, never in a #fragment", async () => {
    const { calls } = deferredFetch()
    const source = new RangeKeyedSource(`${ARCHIVE}?v=2#rev`)
    void source.getBytes(0, 3)
    void new RangeKeyedSource(`${ARCHIVE}#rev`).getBytes(5, 6)
    await vi.waitFor(() => expect(calls).toHaveLength(2))
    expect(calls[0]!.url).toBe(`${ARCHIVE}?v=2&r=0-3`)
    expect(calls[1]!.url).toBe(`${ARCHIVE}?r=5-6`)
    expect(source.getKey()).toBe(`${ARCHIVE}?v=2#rev`)
  })

  it("shares one fetch between identical in-flight reads, each with its own buffer", async () => {
    const { calls, fetchMock } = deferredFetch()
    const source = new RangeKeyedSource(ARCHIVE)
    const a = source.getBytes(0, 3)
    const b = source.getBytes(0, 3)
    const c = source.getBytes(0, 3)
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    calls[0]!.respond([7, 8, 9])
    const [ra, rb, rc] = await Promise.all([a, b, c])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(new Set([ra.data, rb.data, rc.data]).size).toBe(3)
    // Transferring one caller's buffer to a worker (detaching it) leaves the others intact.
    structuredClone(ra.data, { transfer: [ra.data] })
    expect(ra.data.byteLength).toBe(0)
    expect(new Uint8Array(rb.data)).toEqual(new Uint8Array([7, 8, 9]))
    expect(new Uint8Array(rc.data)).toEqual(new Uint8Array([7, 8, 9]))
  })

  it("does not copy the buffer for a single caller", async () => {
    const { calls } = deferredFetch()
    const read = new RangeKeyedSource(ARCHIVE).getBytes(0, 3)
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    calls[0]!.respond([1, 2, 3])
    expect((await read).data.byteLength).toBe(3)
  })

  it("keeps the fetch alive when only one of two callers aborts", async () => {
    const { calls } = deferredFetch()
    const source = new RangeKeyedSource(ARCHIVE)
    const first = new AbortController()
    const a = source.getBytes(0, 3, first.signal)
    const b = source.getBytes(0, 3, new AbortController().signal)
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    first.abort()
    await expect(a).rejects.toThrow()
    expect(calls[0]!.init.signal?.aborted).toBe(false)
    calls[0]!.respond([4, 5, 6])
    expect(new Uint8Array((await b).data)).toEqual(new Uint8Array([4, 5, 6]))
  })

  it("a late joiner shares a fetch even after an earlier caller aborted", async () => {
    const { calls, fetchMock } = deferredFetch()
    const source = new RangeKeyedSource(ARCHIVE)
    const first = new AbortController()
    const a = source.getBytes(0, 3, first.signal)
    const b = source.getBytes(0, 3)
    first.abort()
    await expect(a).rejects.toThrow()
    const c = source.getBytes(0, 3)
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    calls[0]!.respond([1, 2, 3])
    const [rb, rc] = await Promise.all([b, c])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(rb.data).not.toBe(rc.data)
  })

  it("cancels the fetch once every caller aborts, and a later read fetches again", async () => {
    const { calls } = deferredFetch()
    const source = new RangeKeyedSource(ARCHIVE)
    const one = new AbortController()
    const two = new AbortController()
    const a = source.getBytes(0, 3, one.signal)
    const b = source.getBytes(0, 3, two.signal)
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    one.abort()
    two.abort()
    await expect(a).rejects.toThrow()
    await expect(b).rejects.toThrow()
    expect(calls[0]!.init.signal?.aborted).toBe(true)
    const c = source.getBytes(0, 3)
    await vi.waitFor(() => expect(calls).toHaveLength(2))
    calls[1]!.respond([1])
    expect((await c).data.byteLength).toBe(1)
  })

  it("rejects at once with the reason of an already-aborted signal, without fetching", async () => {
    const { fetchMock } = deferredFetch()
    const controller = new AbortController()
    controller.abort(new Error("gone"))
    await expect(new RangeKeyedSource(ARCHIVE).getBytes(0, 3, controller.signal)).rejects.toThrow("gone")
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("an abort after the read settled changes nothing", async () => {
    const { calls } = deferredFetch()
    const controller = new AbortController()
    const source = new RangeKeyedSource(ARCHIVE)
    const read = source.getBytes(0, 3, controller.signal)
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    calls[0]!.respond([1, 2, 3])
    await read
    controller.abort()
    const again = source.getBytes(0, 3)
    await vi.waitFor(() => expect(calls).toHaveLength(2))
    calls[1]!.respond([4])
    expect((await again).data.byteLength).toBe(1)
  })

  it("stops the download when a server ignores Range and sends a whole archive", async () => {
    const { calls } = deferredFetch()
    const read = new RangeKeyedSource(ARCHIVE).getBytes(0, 3)
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    calls[0]!.respond([1, 2, 3, 4], { status: 200, length: 1_000_000 })
    await expect(read).rejects.toThrow(/Byte Serving/)
    expect(calls[0]!.init.signal?.aborted).toBe(true)
  })

  it("refetches one stale cached range from the CDN instead of failing", async () => {
    const { calls } = deferredFetch()
    const read = new RangeKeyedSource(ARCHIVE).getBytes(500, 3, undefined, '"b"')
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    expect(calls[0]!.init.cache).not.toBe("reload")
    calls[0]!.respond([0, 0, 0], { etag: '"a"' })
    await vi.waitFor(() => expect(calls).toHaveLength(2))
    expect(calls[1]!.init.cache).toBe("reload")
    calls[1]!.respond([1, 2, 3], { etag: '"b"' })
    expect(new Uint8Array((await read).data)).toEqual(new Uint8Array([1, 2, 3]))
  })

  it("after a real archive change, reloads and never joins a read started before it", async () => {
    const { calls } = deferredFetch()
    const source = new RangeKeyedSource(ARCHIVE)
    const stale = source.getBytes(0, 3)
    const tile = source.getBytes(500, 3, undefined, '"b"')
    await vi.waitFor(() => expect(calls).toHaveLength(2))
    calls[1]!.respond([1, 2, 3], { etag: '"a"' })
    await vi.waitFor(() => expect(calls).toHaveLength(3))
    calls[2]!.respond([1, 2, 3], { etag: '"a"' }) // still "a" from the CDN: the archive changed
    await expect(tile).rejects.toThrow(/ETag/)
    const header = source.getBytes(0, 3)
    await vi.waitFor(() => expect(calls).toHaveLength(4))
    expect(calls[3]!.init.cache).toBe("reload")
    calls[0]!.respond([9])
    calls[3]!.respond([1, 2, 3])
    expect((await stale).data.byteLength).toBe(1)
    expect((await header).data.byteLength).toBe(3)
  })
})
