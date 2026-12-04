/**
 * MapLibre's compact attribution opens itself once (when the map is added, and again when the
 * style's attributions first arrive), covering a small map with a wide pill. This keeps it a small
 * "i" until someone opens it; from their first click on, MapLibre's own toggle rules.
 *
 * Open means the `maplibregl-compact-show` class AND `<details open>`, so what assistive tech
 * hears always matches what is drawn: MapLibre closes the pill on a map drag by dropping only the
 * class, and this drops `open` with it. Returns a cleanup that stops watching.
 */
export function keepAttributionCollapsed(container: HTMLElement): () => void {
  const attrib = container.querySelector<HTMLElement>(".maplibregl-ctrl-attrib")
  const button = attrib?.querySelector<HTMLElement>(".maplibregl-ctrl-attrib-button")
  if (!attrib || !button || typeof MutationObserver === "undefined") return () => {}
  let clicked = false
  // Reads the settled state, never single mutations: a click changes the class (MapLibre) and
  // then `open` (the native <details> toggle) before this runs, so a click is never undone.
  const sync = () => {
    // A full-width (not compact) credit is always open: MapLibre shows it whole, with no "i".
    if (!attrib.classList.contains("maplibregl-compact")) return
    const shown = attrib.classList.contains("maplibregl-compact-show")
    if (!clicked && shown) attrib.classList.remove("maplibregl-compact-show")
    if ((!clicked || !shown) && attrib.hasAttribute("open")) attrib.removeAttribute("open")
  }
  sync()
  const observer = new MutationObserver(sync)
  observer.observe(attrib, { attributes: true, attributeFilter: ["class", "open"] })
  // Capture runs before MapLibre's own click handler on the button, so its toggle then opens it.
  const onClick = () => {
    clicked = true
  }
  button.addEventListener("click", onClick, true)
  let stopped = false
  return () => {
    if (stopped) return
    stopped = true
    observer.disconnect()
    button.removeEventListener("click", onClick, true)
  }
}
