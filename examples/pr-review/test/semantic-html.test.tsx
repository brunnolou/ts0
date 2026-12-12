// @vitest-environment jsdom
import { createElement, act } from "react"
import { createRoot } from "react-dom/client"
import { renderTree } from "@ts0/react"
import { semanticHtmlTags } from "@ts0/ui-sdk"
import { describe, expect, it, beforeAll, vi } from "vitest"
import {
  compilePrView,
  prCatalog,
  describeCatalogForModel,
} from "../src/runtime/catalog"
import { PrSemanticScope } from "../src/runtime/semantic-scope"

beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
})

function render(source: string) {
  const compiled = compilePrView(`export function View() { return ${source} }`)
  const { view } = compiled
  if (view.initialState !== undefined) {
    throw new Error("Expected a stateless view.")
  }
  return createElement(
    PrSemanticScope,
    null,
    renderTree(view.render({}), compiled.components)
  )
}

describe("semantic HTML", () => {
  it("uses one frozen tag inventory for admission and prompt discovery", () => {
    expect(Object.isFrozen(semanticHtmlTags)).toBe(true)
    for (const tag of semanticHtmlTags) {
      expect(prCatalog.componentOf(tag)).toBeDefined()
      expect(describeCatalogForModel()).toContain(`<${tag}>`)
      expect(prCatalog.componentOf(tag)!.children.max === 0).toBe(
        ["br", "col", "hr", "wbr"].includes(tag)
      )
    }
    expect(describeCatalogForModel()).toContain("htmlFor?:")
    expect(describeCatalogForModel()).toContain("same-view fragments")
    expect(describeCatalogForModel()).toContain(
      'aria-hidden?: boolean | "true" | "false"'
    )
  })

  it("renders labels, titles and decorative text from the agent's review views", async () => {
    const container = document.createElement("div")
    const root = createRoot(container)
    try {
      await act(async () =>
        root.render(
          render(
            '<section aria-label="UI files"><span title="File" aria-hidden="true">·</span><p aria-hidden={false}>Review</p></section>'
          )
        )
      )
      expect(
        container.querySelector("section")?.getAttribute("aria-label")
      ).toBe("UI files")
      expect(container.querySelector("span")?.title).toBe("File")
      expect(container.querySelector("span")?.getAttribute("aria-hidden")).toBe(
        "true"
      )
      expect(container.querySelector("p")?.getAttribute("aria-hidden")).toBe(
        "false"
      )
    } finally {
      await act(async () => root.unmount())
    }
  })

  it("keeps the active and inactive filter states on the rendered Button", async () => {
    const container = document.createElement("div")
    const root = createRoot(container)
    try {
      for (const active of [true, false]) {
        await act(async () =>
          root.render(
            render(`<Button aria-pressed={${active}}>High risk</Button>`)
          )
        )
        expect(
          container.querySelector("button")?.getAttribute("aria-pressed")
        ).toBe(String(active))
      }
    } finally {
      await act(async () => root.unmount())
    }
  })

  it("associates implicit and explicit labels with controls independently in concurrent views", async () => {
    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)
    const source =
      '<section><label>Implicit<Input /></label><label htmlFor="field">Explicit</label><Input id="field" /><a href="#field">Jump</a><button>Local</button></section>'
    try {
      await act(async () => {
        root.render(createElement("div", null, render(source), render(source)))
      })
      const sections = container.querySelectorAll("section")
      const ids: string[] = []
      const scrolls: ReturnType<typeof vi.fn>[] = []
      for (const section of sections) {
        const inputs = section.querySelectorAll("input")
        const labels = section.querySelectorAll("label")
        expect(labels[0]!.control).toBe(inputs[0])
        expect(labels[1]!.control).toBe(inputs[1])
        expect(inputs[1]!.labels?.[0]).toBe(labels[1])
        expect(section.querySelector("a")!.getAttribute("href")).toBe(
          `#${inputs[1]!.id}`
        )
        expect(section.querySelector("button")!.type).toBe("button")
        const scroll = vi.fn()
        inputs[1]!.scrollIntoView = scroll
        scrolls.push(scroll)
        ids.push(inputs[1]!.id)
      }
      expect(sections).toHaveLength(2)
      expect(new Set(ids).size).toBe(2)
      expect(ids).not.toContain("field")
      const click = new MouseEvent("click", { bubbles: true, cancelable: true })
      container.querySelector("a")!.dispatchEvent(click)
      expect(click.defaultPrevented).toBe(true)
      expect(scrolls[0]).toHaveBeenCalledOnce()
      expect(scrolls[1]).not.toHaveBeenCalled()
    } finally {
      await act(async () => root.unmount())
      container.remove()
    }
  })

  it.each(["Input", "Textarea", "Checkbox", "Switch"])(
    "associates explicit labels with %s",
    async (control) => {
      const container = document.createElement("div")
      document.body.append(container)
      const root = createRoot(container)
      try {
        await act(async () =>
          root.render(
            render(
              `<section><label htmlFor="control">Name</label><${control} id="control" /></section>`
            )
          )
        )
        const label = container.querySelector("label")!
        expect(label.control).not.toBeNull()
        expect(label.control!.id).toBe(label.htmlFor)
        expect(label.htmlFor).not.toBe("control")
      } finally {
        await act(async () => root.unmount())
        container.remove()
      }
    }
  )

  it.each([
    '<a href="https://example.com">External</a>',
    '<a href="javascript:alert(1)">Script</a>',
    '<a href="/">Host</a>',
    '<a href="#">Empty</a>',
    '<a href="#field" target="_blank">Target</a>',
    '<label htmlFor="bad id">Bad</label>',
    '<Input id="bad:id" />',
    '<button type="submit">Submit</button>',
    '<div onClick="bad">Handler</div>',
    '<section aria-labelledby="external">Files</section>',
    "<section aria-label={42}>Files</section>",
    '<span aria-hidden="yes">Text</span>',
    "<span aria-hidden={1}>Text</span>",
    '<Button aria-pressed="true">High risk</Button>',
    '<Button aria-pressed="mixed">High risk</Button>',
    "<iframe />",
    "<br>Children</br>",
  ])("rejects unsafe or invalid markup %s", (source) => {
    expect(() => render(source)).toThrow()
  })

  it("renders semantic markup and void elements", async () => {
    const container = document.createElement("div")
    const root = createRoot(container)
    try {
      await act(async () =>
        root.render(
          render(
            '<section><fieldset><legend>Controls</legend><label>Name<Input /></label></fieldset><details open={true}><summary>More</summary><h6>Text<br />next<wbr /></h6><hr /><table><caption>Data</caption><colgroup><col span={2} /></colgroup><thead><tr><th scope="col">Heading</th></tr></thead><tbody><tr><td colSpan={2}>Value</td></tr></tbody></table></details></section>'
          )
        )
      )
      expect(container.querySelector("details")!.open).toBe(true)
      expect(container.querySelector("th")!.scope).toBe("col")
      expect(container.querySelector("td")!.colSpan).toBe(2)
      expect(container.querySelectorAll("br,col,hr,wbr")).toHaveLength(4)
    } finally {
      await act(async () => root.unmount())
    }
  })
})
