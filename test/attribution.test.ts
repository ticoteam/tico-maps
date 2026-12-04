import { describe, expect, it } from "vitest"
import { keepAttributionCollapsed } from "../src/attribution"

function attributionDom() {
  const container = document.createElement("div")
  const attrib = document.createElement("details")
  attrib.className = "maplibregl-ctrl maplibregl-ctrl-attrib maplibregl-compact maplibregl-compact-show"
  attrib.setAttribute("open", "")
  const button = document.createElement("summary")
  button.className = "maplibregl-ctrl-attrib-button"
  attrib.append(button)
  container.append(attrib)
  document.body.append(container)
  return { container, attrib, button }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

/**
 * The credit as MapLibre 5/6 builds it: auto-opened, with MapLibre's own click toggle on the
 * button (the native <details> toggle then flips `open`), and its drag rule (drops the class only).
 */
function mapLibreAttribution() {
  const dom = attributionDom()
  const { attrib, button } = dom
  button.addEventListener("click", () => {
    if (attrib.classList.contains("maplibregl-compact-show")) {
      attrib.setAttribute("open", "")
      attrib.classList.remove("maplibregl-compact-show")
    } else {
      attrib.classList.add("maplibregl-compact-show")
      attrib.removeAttribute("open")
    }
  })
  const drag = () => attrib.classList.remove("maplibregl-compact-show")
  return { ...dom, drag }
}

const isOpen = (attrib: HTMLElement) => attrib.classList.contains("maplibregl-compact-show") && attrib.hasAttribute("open")
const isClosed = (attrib: HTMLElement) => !attrib.classList.contains("maplibregl-compact-show") && !attrib.hasAttribute("open")

describe("keepAttributionCollapsed", () => {
  it("folds the credit to the small i: removes both the show class and <details open>", () => {
    const { container, attrib } = attributionDom()
    keepAttributionCollapsed(container)
    expect(attrib.classList.contains("maplibregl-compact-show")).toBe(false)
    expect(attrib.hasAttribute("open")).toBe(false)
  })

  it("folds it again when MapLibre reopens it (attributions arriving later)", async () => {
    const { container, attrib } = attributionDom()
    keepAttributionCollapsed(container)
    attrib.classList.add("maplibregl-compact-show")
    attrib.setAttribute("open", "")
    await flush()
    expect(attrib.classList.contains("maplibregl-compact-show")).toBe(false)
    expect(attrib.hasAttribute("open")).toBe(false)
  })

  describe("after the user's first click", () => {
    it("opens on that click, without the watcher folding it back", async () => {
      const { container, attrib, button } = mapLibreAttribution()
      keepAttributionCollapsed(container)
      await flush()
      button.click()
      expect(isOpen(attrib)).toBe(true)
      await flush()
      expect(isOpen(attrib)).toBe(true)
      expect(attrib.classList.contains("maplibregl-compact-show")).toBe(true)
    })

    it("a map drag that closes the pill drops <details open> too", async () => {
      const { container, attrib, button, drag } = mapLibreAttribution()
      keepAttributionCollapsed(container)
      button.click()
      await flush()
      drag()
      await flush()
      expect(attrib.classList.contains("maplibregl-compact-show")).toBe(false)
      expect(attrib.hasAttribute("open")).toBe(false)
    })

    it("a second click reopens it, and a third closes it", async () => {
      const { container, attrib, button, drag } = mapLibreAttribution()
      keepAttributionCollapsed(container)
      button.click()
      await flush()
      drag()
      await flush()
      button.click()
      await flush()
      expect(isOpen(attrib)).toBe(true)
      button.click()
      await flush()
      expect(isClosed(attrib)).toBe(true)
      button.click()
      await flush()
      expect(isOpen(attrib)).toBe(true)
    })

    it("a click that closes it leaves it closed", async () => {
      const { container, attrib, button } = mapLibreAttribution()
      keepAttributionCollapsed(container)
      button.click()
      await flush()
      button.click()
      await flush()
      expect(isClosed(attrib)).toBe(true)
    })
  })

  it("leaves a responsive credit open once MapLibre widens it to full credits", async () => {
    const { container, attrib, button } = mapLibreAttribution()
    keepAttributionCollapsed(container)
    button.click()
    await flush()
    // MapLibre's _updateCompact on a resize past 640px.
    attrib.setAttribute("open", "")
    attrib.classList.remove("maplibregl-compact", "maplibregl-compact-show")
    await flush()
    expect(attrib.hasAttribute("open")).toBe(true)
    // And before any click too.
    const wide = attributionDom()
    wide.attrib.classList.remove("maplibregl-compact", "maplibregl-compact-show")
    keepAttributionCollapsed(wide.container)
    await flush()
    expect(wide.attrib.hasAttribute("open")).toBe(true)
  })

  it("the returned cleanup stops watching, before or after a click", async () => {
    const { container, attrib } = attributionDom()
    const stop = keepAttributionCollapsed(container)
    stop()
    stop()
    attrib.setAttribute("open", "")
    await flush()
    expect(attrib.hasAttribute("open")).toBe(true)

    const clicked = mapLibreAttribution()
    const stopClicked = keepAttributionCollapsed(clicked.container)
    clicked.button.click()
    await flush()
    stopClicked()
    clicked.drag()
    await flush()
    expect(clicked.attrib.hasAttribute("open")).toBe(true)
  })

  it("is a no-op without an attribution control", () => {
    const stop = keepAttributionCollapsed(document.createElement("div"))
    expect(stop).toBeTypeOf("function")
    stop()
  })
})
