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

  it("stops on the first click, so the user's own toggle opens it", async () => {
    const { container, attrib, button } = attributionDom()
    keepAttributionCollapsed(container)
    button.click()
    attrib.classList.add("maplibregl-compact-show")
    attrib.setAttribute("open", "")
    await flush()
    expect(attrib.classList.contains("maplibregl-compact-show")).toBe(true)
    expect(attrib.hasAttribute("open")).toBe(true)
  })

  it("the returned cleanup stops watching", async () => {
    const { container, attrib } = attributionDom()
    const stop = keepAttributionCollapsed(container)
    stop()
    stop()
    attrib.setAttribute("open", "")
    await flush()
    expect(attrib.hasAttribute("open")).toBe(true)
  })

  it("is a no-op without an attribution control", () => {
    const stop = keepAttributionCollapsed(document.createElement("div"))
    expect(stop).toBeTypeOf("function")
    stop()
  })
})
