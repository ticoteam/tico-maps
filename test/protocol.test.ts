import { afterEach, describe, expect, it, vi } from "vitest"
import { addProtocol, setWorkerUrl, type AddProtocolAction } from "maplibre-gl"
import { registerTicoProtocol } from "../src/protocol"
import { deferredFetch } from "./helpers"

vi.mock("maplibre-gl", () => ({ addProtocol: vi.fn(), setWorkerUrl: vi.fn() }))

const ARCHIVE = "https://tiles.example/planet.pmtiles"

afterEach(() => vi.unstubAllGlobals())

describe("registerTicoProtocol", () => {
  it("registers pmtiles:// once per page and sets the worker URL only when it changes", () => {
    expect(registerTicoProtocol({ workerUrl: "/w.mjs" })).toBe(true)
    expect(registerTicoProtocol({ workerUrl: "/w.mjs" })).toBe(false)
    expect(registerTicoProtocol()).toBe(false)
    expect(addProtocol).toHaveBeenCalledTimes(1)
    expect(vi.mocked(addProtocol).mock.calls[0]![0]).toBe("pmtiles")
    expect(setWorkerUrl).toHaveBeenCalledTimes(1)
    registerTicoProtocol({ workerUrl: "/w2.mjs" })
    expect(setWorkerUrl).toHaveBeenLastCalledWith("/w2.mjs")
  })

  it("reads an archive through range-keyed URLs even when a tile comes before its TileJSON", async () => {
    const { calls } = deferredFetch()
    registerTicoProtocol()
    const handler = vi.mocked(addProtocol).mock.calls[0]![1] as AddProtocolAction
    const tile = handler({ url: `pmtiles://${ARCHIVE}/1/0/0`, type: "arrayBuffer" }, new AbortController())
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    expect(calls[0]!.url).toBe(`${ARCHIVE}?r=0-16384`)
    calls[0]!.respond([0, 0, 0]) // not a PMTiles header, so the tile read ends
    await expect(tile).rejects.toThrow()
  })

  it("uses range-keyed URLs for the TileJSON request too", async () => {
    const { calls } = deferredFetch()
    const handler = vi.mocked(addProtocol).mock.calls[0]![1] as AddProtocolAction
    const other = "https://tiles.example/other.pmtiles"
    const json = handler({ url: `pmtiles://${other}`, type: "json" }, new AbortController())
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    expect(calls[0]!.url).toBe(`${other}?r=0-16384`)
    calls[0]!.respond([0])
    await expect(json).rejects.toThrow()
  })
})
