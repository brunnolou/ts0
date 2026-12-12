// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"
import { IngredientReference } from "../src/components/host/ingredient-reference"
import { prCatalog } from "../src/runtime/catalog"

it("shows the real public catalog, event values, payloads and binding sites", () => {
  const html = renderToStaticMarkup(<IngredientReference />)
  const container = document.createElement("div")
  container.innerHTML = html
  const text = container.textContent!
  const description = prCatalog.describe()
  for (const name of Object.keys(description.components)) {
    if (name !== "Pending" && name !== "SummaryRequest") {
      expect(
        [...container.querySelectorAll("summary")].some(
          (summary) =>
            summary.textContent === name || summary.textContent === `<${name}>`
        )
      ).toBe(true)
    }
  }
  expect(text).toContain("Input.onValueChange")
  expect(text).toContain("event value: string")
  expect(text).toContain("Checkbox.onCheckedChange")
  expect(text).toContain("event value: boolean")
  expect(text).toContain("text: string")
  for (const command of Object.values(description.commands)) {
    for (const site of command.props) {
      expect(text).toContain(site)
    }
  }
  expect(text).not.toContain("SummaryRequest")
  expect(text).toContain("current PR")
})

it("orders results and independently caps only the two reference lists", () => {
  const container = document.createElement("div")
  container.innerHTML = renderToStaticMarkup(<IngredientReference />)
  expect(
    [...container.querySelectorAll("h3")].map((node) => node.textContent)
  ).toEqual([
    "View-granted host commands",
    "Components & native tags",
    "Local actions",
  ])
  const regions = [...container.querySelectorAll('[role="region"]')]
  expect(regions).toHaveLength(2)
  for (const [index, region] of regions.entries()) {
    expect(region.getAttribute("tabindex")).toBe("0")
    expect(region.classList.contains("overflow-y-auto")).toBe(true)
    expect(region.classList.contains("max-h-[min(50dvh,24rem)]")).toBe(true)
    expect(region.className).not.toMatch(/(?:^| )min-h-|(?:^| )h-/)
    expect(region.querySelector("h3, input")).toBeNull()
    const heading =
      document.getElementById(region.getAttribute("aria-labelledby")!) ??
      container.querySelector(
        `[id="${region.getAttribute("aria-labelledby")}"]`
      )
    expect(heading?.textContent).toBe(
      index === 0 ? "Components & native tags" : "Local actions"
    )
  }
  expect(regions[0].querySelectorAll("details").length).toBeGreaterThan(10)
  expect(regions[1].children.length).toBeGreaterThan(1)
  expect(container.querySelector("h4")?.closest('[role="region"]')).toBeNull()
})

it("searches commands and shows a useful empty result", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  try {
    await act(() => root.render(<IngredientReference />))
    const input = container.querySelector("input")!
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )!.set!
    async function search(value: string) {
      await act(() => {
        setter.call(input, value)
        input.dispatchEvent(new Event("input", { bubbles: true }))
      })
    }
    await search("copyText")
    expect(container.querySelector("h4")?.textContent).toBe("copyText")
    expect(
      [...container.querySelectorAll("h4")].map(
        (heading) => heading.textContent
      )
    ).toEqual(["copyText"])
    await search("Checkbox.onCheckedChange")
    const regions = container.querySelectorAll('[role="region"]')
    expect(regions[1].children).toHaveLength(1)
    expect(regions[1].textContent).toContain("Checkbox.onCheckedChange")
    await search("no-such-ingredient")
    for (const region of regions) {
      expect(region.children).toHaveLength(0)
    }
    expect(container.querySelector('[role="status"]')?.textContent).toContain(
      "No ingredients match"
    )
  } finally {
    await act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  }
})
