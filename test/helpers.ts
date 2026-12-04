import { vi } from "vitest"

export interface FetchCall {
  url: string
  init: RequestInit
  respond: (bytes: number[], init?: { status?: number; etag?: string; length?: number }) => void
}

/** A fetch that resolves only when told to, and rejects like the browser when aborted. */
export function deferredFetch() {
  const calls: FetchCall[] = []
  const fetchMock = vi.fn((url: string, init: RequestInit) => {
    const signal = init.signal as AbortSignal
    return new Promise<Response>((resolve, reject) => {
      signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")))
      calls.push({
        url,
        init,
        respond: (bytes, { status = 206, etag = '"a"', length } = {}) => {
          const headers: Record<string, string> = { ETag: etag }
          if (length != null) headers["Content-Length"] = String(length)
          resolve(new Response(new Uint8Array(bytes), { status, headers }))
        },
      })
    })
  })
  vi.stubGlobal("fetch", fetchMock)
  return { calls, fetchMock }
}

/** A matchMedia stub whose `prefers-color-scheme: dark` answer can be flipped. */
export function stubColorScheme(dark: boolean) {
  const listeners = new Set<(e: { matches: boolean }) => void>()
  const query = {
    get matches() {
      return dark
    },
    media: "(prefers-color-scheme: dark)",
    addEventListener: (_: string, l: (e: { matches: boolean }) => void) => listeners.add(l),
    removeEventListener: (_: string, l: (e: { matches: boolean }) => void) => listeners.delete(l),
  }
  vi.stubGlobal("matchMedia", vi.fn(() => query))
  return {
    set(next: boolean) {
      dark = next
      for (const l of [...listeners]) l({ matches: next })
    },
    listenerCount: () => listeners.size,
  }
}

/** Gives a jsdom element a layout size (jsdom reports 0×0 for everything). */
export function setSize(el: HTMLElement, width: number, height: number) {
  Object.defineProperty(el, "clientWidth", { configurable: true, get: () => width })
  Object.defineProperty(el, "clientHeight", { configurable: true, get: () => height })
}

interface StyleSwap {
  diff?: boolean
  transformStyle?: (previous: unknown, next: unknown) => unknown
}

/**
 * Makes a fake map follow MapLibre's rule that a transformed `setStyle()` waits until the current
 * style has loaded (a replaced style drops what waited on it, and the map never hears the load of a
 * style that a queued swap replaces), and lets a test hang a style URL: it never loads.
 */
export function mapLibreStyleQueue(map: {
  styles: unknown[]
  style: unknown
  setStyle(style: unknown, options?: StyleSwap): unknown
  fire(type: string, data?: Record<string, unknown>): unknown
}) {
  const hung = new Set<unknown>()
  const setStyle = map.setStyle.bind(map)
  const fire = map.fire.bind(map)
  let loaded = map.styles.length === 0
  let queued: (() => void)[] = []
  map.setStyle = (style: unknown, options: StyleSwap = {}) => {
    if (options.transformStyle && map.styles.length > 0 && !loaded) {
      queued.push(() => map.setStyle(style, options))
      return map
    }
    queued = []
    loaded = false
    return setStyle(style, options)
  }
  map.fire = (type: string, data?: Record<string, unknown>) => {
    if (type === "style.load") {
      if (hung.has(map.style)) return map
      loaded = true
      if (queued.length > 0) {
        const run = queued
        queued = []
        for (const swap of run) swap()
        return map
      }
    }
    return fire(type, data)
  }
  return {
    hang: (url: string) => hung.add(url),
    release: (url: string) => hung.delete(url),
    queuedCount: () => queued.length,
  }
}
