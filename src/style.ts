/** The public Tico Maps host. Styles live at `/styles/dark.json` and `/styles/light.json`. */
export const TICO_MAPS_DEFAULT_URL = "https://maps.tico.dev"

/** `auto` follows the device's `prefers-color-scheme`. */
export type TicoMapTheme = "dark" | "light" | "auto"
export type TicoResolvedTheme = "dark" | "light"

const DARK_QUERY = "(prefers-color-scheme: dark)"

/** The media query `auto` follows, or null where `matchMedia` is missing (SSR, jsdom). */
export function darkSchemeQuery(): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null
  try {
    return window.matchMedia(DARK_QUERY)
  } catch {
    return null
  }
}

/** `dark` or `light`; `auto` reads `prefers-color-scheme` now (light when it can't be read). */
export function resolveTheme(theme: TicoMapTheme): TicoResolvedTheme {
  if (theme === "dark" || theme === "light") return theme
  return darkSchemeQuery()?.matches ? "dark" : "light"
}

/**
 * A host with surrounding whitespace and trailing slashes removed. Blank means the default host;
 * `/` means this site's root, so its styles load from `/styles/{theme}.json`.
 */
export function normalizeBaseUrl(baseUrl?: string | null): string {
  const trimmed = (baseUrl ?? "").trim()
  if (!trimmed) return TICO_MAPS_DEFAULT_URL
  return trimmed.replace(/\/+$/, "")
}

/**
 * The MapLibre style URL for a theme: `${baseUrl}/styles/${theme}.json`.
 * A custom `baseUrl` (your own mirror of the tiles bucket) follows the same layout.
 */
export function ticoMapStyleUrl(theme: TicoMapTheme = "auto", baseUrl?: string): string {
  return `${normalizeBaseUrl(baseUrl)}/styles/${resolveTheme(theme)}.json`
}
