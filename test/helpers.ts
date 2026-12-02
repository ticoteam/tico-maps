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
