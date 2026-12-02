import { EtagMismatch, FetchSource, type RangeResponse, type Source } from "pmtiles"

interface RangeWaiter {
  resolve: (resp: RangeResponse) => void
  reject: (err: unknown) => void
}

interface SharedRange {
  controller: AbortController
  waiters: Set<RangeWaiter>
}

/**
 * A pmtiles `Source` that fetches each byte range at its own URL (`?r=<offset>-<length>`) and shares
 * a range that is already in flight.
 *
 * The CDN ignores the query string, so every range is still the same cached object. The browser,
 * however, now caches each range separately, so parallel tile reads stop queuing behind Chrome's
 * one-request-at-a-time cache lock on a single URL.
 *
 * - Callers sharing a fetch each get their own copy of the bytes (MapLibre transfers tile buffers).
 * - One caller aborting only cancels the fetch when nobody else is still waiting on it.
 * - A range whose cached copy is stale (ETag mismatch) is refetched from the CDN once before the
 *   archive is reported as changed; after that, reads skip the browser cache.
 */
export class RangeKeyedSource implements Source {
  private readonly url: string
  private readonly inFlight = new Map<string, SharedRange>()
  private mustReload = false

  constructor(url: string) {
    this.url = url
  }

  getKey(): string {
    return this.url
  }

  getBytes(offset: number, length: number, signal?: AbortSignal, etag?: string): Promise<RangeResponse> {
    if (signal?.aborted) return Promise.reject(signal.reason)
    // Once an ETag changes, reads skip the browser cache and never join a read started before it.
    const key = `${offset}-${length}-${etag ?? ""}-${this.mustReload}`
    const entry = this.inFlight.get(key) ?? this.startRange(key, offset, length, etag)
    return new Promise<RangeResponse>((resolve, reject) => {
      const waiter: RangeWaiter = {
        resolve: (resp) => {
          signal?.removeEventListener("abort", onAbort)
          resolve(resp)
        },
        reject: (err) => {
          signal?.removeEventListener("abort", onAbort)
          reject(err)
        },
      }
      const onAbort = () => {
        if (!entry.waiters.delete(waiter)) return
        if (entry.waiters.size === 0) {
          if (this.inFlight.get(key) === entry) this.inFlight.delete(key)
          entry.controller.abort()
        }
        reject(signal?.reason)
      }
      entry.waiters.add(waiter)
      signal?.addEventListener("abort", onAbort, { once: true })
    })
  }

  private startRange(key: string, offset: number, length: number, etag?: string): SharedRange {
    const entry: SharedRange = { controller: new AbortController(), waiters: new Set() }
    this.inFlight.set(key, entry)
    // A `#fragment` must stay out of the request URL, or the range key would land in the fragment.
    const base = this.url.split("#")[0] ?? this.url
    const rangeUrl = `${base}${base.includes("?") ? "&" : "?"}r=${offset}-${length}`
    const fetchRange = (reload: boolean) => {
      const range = new FetchSource(rangeUrl)
      range.mustReload = reload
      return range.getBytes(offset, length, entry.controller.signal, etag)
    }
    const reloaded = this.mustReload
    const finish = (settle: (waiter: RangeWaiter) => void) => {
      if (this.inFlight.get(key) === entry) this.inFlight.delete(key)
      const waiters = [...entry.waiters]
      entry.waiters.clear()
      for (const waiter of waiters) settle(waiter)
    }
    fetchRange(reloaded)
      .catch((err: unknown) => {
        if (reloaded || !(err instanceof EtagMismatch)) throw err
        this.mustReload = true
        // Each range is its own browser-cache entry, so one can be stale while the header is
        // fresh: refetch it from the CDN once before reporting the archive as changed.
        return fetchRange(true)
      })
      .then(
        (resp) => {
          const shared = entry.waiters.size > 1
          finish((waiter) => waiter.resolve(shared ? { ...resp, data: resp.data.slice(0) } : resp))
        },
        (err: unknown) => {
          // Stop the body too (e.g. a server that ignored Range and is sending the whole archive).
          entry.controller.abort()
          finish((waiter) => waiter.reject(err))
        },
      )
    return entry
  }
}
