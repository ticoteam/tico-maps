import { afterEach, describe, expect, it, vi } from "vitest"

afterEach(() => {
  vi.restoreAllMocks()
  vi.resetModules()
})

describe("supportsWebGL2", () => {
  it("is true when a webgl2 context can be made, and releases the probe context", async () => {
    const loseContext = vi.fn()
    const getContext = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue({ getExtension: () => ({ loseContext }) } as never)
    const { supportsWebGL2 } = await import("../src/webgl")
    expect(supportsWebGL2()).toBe(true)
    expect(supportsWebGL2()).toBe(true)
    expect(getContext).toHaveBeenCalledTimes(1)
    expect(getContext).toHaveBeenCalledWith("webgl2")
    expect(loseContext).toHaveBeenCalledTimes(1)
  })

  it("is false when there is no webgl2 context", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
    const { supportsWebGL2 } = await import("../src/webgl")
    expect(supportsWebGL2()).toBe(false)
  })

  it("is false when asking for a context throws", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => {
      throw new Error("blocked")
    })
    const { supportsWebGL2 } = await import("../src/webgl")
    expect(supportsWebGL2()).toBe(false)
  })
})
