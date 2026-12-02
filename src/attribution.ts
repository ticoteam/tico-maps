/**
 * MapLibre's compact attribution opens itself once (when the map is added, and again when the
 * style's attributions first arrive), covering a small map with a wide pill. This keeps it a small
 * "i" until someone opens it; from their first click on, MapLibre's own toggle rules.
 *
 * Collapsed means no `maplibregl-compact-show` class AND no `<details open>`, so what assistive
 * tech hears matches what is drawn. Returns a cleanup that stops watching.
 */
export function keepAttributionCollapsed(container: HTMLElement): () => void {
  const attrib = container.querySelector<HTMLElement>(".maplibregl-ctrl-attrib")
  const button = attrib?.querySelector<HTMLElement>(".maplibregl-ctrl-attrib-button")
  if (!attrib || !button || typeof MutationObserver === "undefined") return () => {}
  const collapse = () => {
    if (attrib.classList.contains("maplibregl-compact-show")) attrib.classList.remove("maplibregl-compact-show")
    if (attrib.hasAttribute("open")) attrib.removeAttribute("open")
  }
  collapse()
  const observer = new MutationObserver(collapse)
  observer.observe(attrib, { attributes: true, attributeFilter: ["class", "open"] })
  let stopped = false
  // Capture runs before MapLibre's own click handler on the button, so its toggle then opens it.
  const stop = () => {
    if (stopped) return
    stopped = true
    observer.disconnect()
    button.removeEventListener("click", stop, true)
  }
  button.addEventListener("click", stop, true)
  return stop
}
