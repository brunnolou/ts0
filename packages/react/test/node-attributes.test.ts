import { createElement } from "react"
import type { ReactNode } from "react"
import { renderToStaticMarkup, renderToString } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import {
  CatalogError,
  defineCatalog,
  prop,
  renderTree,
  resolveDashboardSlots,
  SectionStream,
  Ts0View,
  type ValidatedElementNode,
} from "../src/index.js"
import { compileStatelessView } from "./compile-stateless-view.js"

const catalog = defineCatalog({
  components: {
    div: {
      children: true,
      props: { "data-line": prop.optional(prop.string()) },
    },
    Card: { children: true },
  },
})
const Card = vi.fn(
  ({ children, ...rest }: { children?: ReactNode }): ReactNode =>
    createElement("section", rest, children)
)
const components = { div: "div", Card } as const
const source = [
  "export const View = () => <div data-line='guest'>",
  "  <Card><>text</></Card>",
  "</div>",
].join("\n")
const view = compileStatelessView(source, { catalog })
const tree = view.render({})

function lineOf(node: ValidatedElementNode) {
  return { "data-src": view.sourceOf(node)?.line ?? 0 }
}

describe("nodeAttributes", () => {
  it("marks string tags and function components, but not fragments", () => {
    const nodeAttributes = vi.fn(lineOf)
    expect(
      renderToStaticMarkup(renderTree(tree, components, { nodeAttributes }))
    ).toBe(
      '<div data-line="guest" data-src="1"><section data-src="2">text</section></div>'
    )
    expect(nodeAttributes.mock.calls.map(([node]) => node.type)).toEqual([
      "div",
      "Card",
    ])
  })

  it("rejects a name the guest already passes as a prop", () => {
    const render = () =>
      renderTree(tree, components, {
        nodeAttributes: (node) =>
          node.type === "div" ? { "data-line": "host" } : undefined,
      })
    expect(render).toThrow(CatalogError)
    expect(render).toThrow('cannot set "data-line"')
  })

  it("renders exactly as before without the option", () => {
    Card.mockClear()
    const markup = renderToStaticMarkup(renderTree(tree, components))
    expect(markup).toBe('<div data-line="guest"><section>text</section></div>')
    expect(Object.keys(Card.mock.lastCall![0])).toEqual(["children"])
  })

  it.each([
    [{ title: "x" }, 'cannot set "title"'],
    [{ "data-x": { a: 1 } }, 'cannot set "data-x"'],
    [{ "data-x": undefined }, 'cannot set "data-x"'],
    [{ "data-x": Number.NaN }, 'cannot set "data-x"'],
    [{ "data-Line": "x" }, 'cannot set "data-Line"'],
    [{ "data-x y": "x" }, 'cannot set "data-x y"'],
    [5, "must return a plain object or undefined"],
    ["ab", "must return a plain object or undefined"],
    [null, "must return a plain object or undefined"],
    [[], "must return a plain object or undefined"],
    [new Map(), "must return a plain object or undefined"],
  ])("rejects %j", (attributes, message) => {
    const render = () =>
      renderTree(tree, components, {
        nodeAttributes: () => attributes as never,
      })
    expect(render).toThrow(CatalogError)
    expect(render).toThrow(message)
  })

  it("passes through Ts0View", () => {
    const markup = renderToStaticMarkup(
      createElement(Ts0View, { view, components, nodeAttributes: lineOf })
    )
    expect(markup).toBe(
      '<div data-line="guest" data-src="1"><section data-src="2">text</section></div>'
    )
  })

  it("passes through SectionStream", async () => {
    const { resolved, slots } = await resolveDashboardSlots({
      slots: ["main"],
      catalog,
      generate: () => "export const View = () => <Card>main</Card>",
    })
    const markup = renderToString(
      createElement(SectionStream, {
        stream: () => [],
        slots,
        catalog,
        components,
        initialSlots: resolved,
        nodeAttributes: () => ({ "data-slot": "main" }),
      })
    )
    expect(markup).toBe(
      '<!--$--><section data-slot="main">main</section><!--/$-->'
    )
  })
})
