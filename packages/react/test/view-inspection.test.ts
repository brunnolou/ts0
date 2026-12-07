import { compile } from "@ts0/core"
import { describe, expect, it } from "vitest"
import {
  compileTsxView,
  defineCatalog,
  prop,
  serializeTree,
  type ValidatedElementNode,
  type ValidatedTreeNode,
} from "../src/index.js"
import { compileStatelessView } from "./compile-stateless-view.js"

function compileStatefulView(source: string) {
  const view = compileTsxView(source, { catalog })
  if (view.initialState === undefined) {
    throw new Error("Expected a stateful test view.")
  }
  return view
}

const catalog = defineCatalog({
  components: {
    div: { children: true },
    h2: { children: true },
    p: { children: true },
    li: { children: true, props: { key: prop.optional(prop.string()) } },
    BigNumber: { props: { count: prop.number() } },
    Button: { children: true },
  },
})

function element(node: ValidatedTreeNode | undefined): ValidatedElementNode {
  if (node === null || node === undefined || typeof node === "string") {
    throw new Error("Expected an element.")
  }
  return node
}

function child(node: ValidatedTreeNode, ...path: number[]) {
  let current = element(node)
  for (const index of path) {
    current = element(current.children[index])
  }
  return current
}

function columnOf(source: string, line: number, text: string) {
  return source.split("\n")[line - 1]!.indexOf(text) + 1
}

describe("view.sourceOf", () => {
  it("locates elements built inside a guest component", () => {
    const source = [
      "function Card({ title, children }) {",
      "  return <div><h2>{title}</h2>{children}</div>",
      "}",
      "export const View = (d) => <Card title='Orders'>",
      "  <BigNumber count={d.orders} />",
      "</Card>",
    ].join("\n")
    const view = compileStatelessView(source, { catalog })
    const tree = view.render({ orders: 3 })
    const card = element(tree)
    expect(card.type).toBe("div")
    expect(view.sourceOf(card)).toEqual({
      line: 2,
      column: columnOf(source, 2, "<div>"),
    })
    expect(view.sourceOf(child(tree, 0))).toEqual({
      line: 2,
      column: columnOf(source, 2, "<h2>"),
    })
    expect(view.sourceOf(child(tree, 1))).toEqual({
      line: 5,
      column: columnOf(source, 5, "<BigNumber"),
    })
  })

  it("follows flattened arrays, skipped nulls, fragments and keys", () => {
    // Fragments have no JSX site of their own. Their children keep theirs.
    const source = [
      "export const View = (d) => <div>",
      "  {null}{false}{1}",
      "  {[[<p>a</p>, null], [<>",
      "    <p>b</p>",
      "  </>]]}",
      "  {d.items.map((item) => <li key={item}>{item}</li>)}",
      "</div>",
    ].join("\n")
    const view = compileStatelessView(source, { catalog })
    const tree = view.render({ items: ["x", "y"] })
    const root = element(tree)
    expect(root.children.map((node) => typeof node)).toEqual([
      "string",
      "object",
      "object",
      "object",
      "object",
    ])
    expect(view.sourceOf(root.children[0]!)).toBeUndefined()
    expect(view.sourceOf(child(tree, 1))).toEqual({
      line: 3,
      column: columnOf(source, 3, "<p>"),
    })
    const fragment = child(tree, 2)
    expect(fragment.type).toBeNull()
    expect(view.sourceOf(fragment)).toBeUndefined()
    expect(view.sourceOf(child(tree, 2, 0))).toEqual({
      line: 4,
      column: columnOf(source, 4, "<p>"),
    })
    for (const index of [3, 4]) {
      expect(view.sourceOf(child(tree, index))).toEqual({
        line: 6,
        column: columnOf(source, 6, "<li"),
      })
    }
  })

  it("returns undefined for text, synthetic roots and other programs", () => {
    const source = "export const View = () => [<p>a</p>, <p>b</p>]"
    const view = compileStatelessView(source, { catalog })
    const tree = view.render()
    const root = element(tree)
    expect(root.type).toBeNull()
    expect(view.sourceOf(root)).toBeUndefined()
    expect(view.sourceOf(child(tree, 0))).toEqual({ line: 1, column: 28 })
    expect(view.sourceOf("text")).toBeUndefined()
    expect(view.sourceOf(null)).toBeUndefined()

    const twin = compileStatelessView(source, { catalog })
    expect(twin.sourceOf(child(tree, 0))).toBeUndefined()

    const sameRecords = catalog.validateTree(serializeTree(tree))
    expect(view.sourceOf(child(sameRecords, 0))).toEqual({
      line: 1,
      column: 28,
    })
    const decoded = catalog.validateTree(
      JSON.parse(JSON.stringify(serializeTree(tree)))
    )
    expect(view.sourceOf(child(decoded, 0))).toBeUndefined()
  })

  it("locates a guest declaration that shadows a catalog name", () => {
    const source = [
      "function Button({ label }) {",
      "  return <p>{label}</p>",
      "}",
      "export const View = () => <Button label='x' />",
    ].join("\n")
    const view = compileStatelessView(source, { catalog })
    const tree = element(view.render())
    expect(tree.type).toBe("p")
    expect(view.sourceOf(tree)).toEqual({ line: 2, column: 10 })
  })

  it("locates nodes in stateful views and copied records not at all", () => {
    const source = [
      "export const initialState = () => ({ n: 1 })",
      "export const reducer = (state) => state",
      "export const View = (d, state) => {",
      "  const item = <p>{state.n}</p>",
      "  return <div>{item}{{ ...item }}</div>",
      "}",
    ].join("\n")
    const view = compileStatefulView(source)
    const tree = view.render(undefined, { n: 1 })
    expect(view.sourceOf(child(tree, 0))).toEqual({ line: 4, column: 16 })
    expect(view.sourceOf(child(tree, 1))).toBeUndefined()
  })
})

describe("view.renderWithMetrics", () => {
  it("returns the tree and the cost of the same guest call", () => {
    const source =
      "export const View = (d) => <div>{d.items.map((n) => <p>{n}</p>)}</div>"
    const view = compileStatelessView(source, {
      catalog,
      limits: { maxFuel: 5_000, maxMemory: 20_000 },
    })
    const data = { items: [1, 2, 3] }
    const { tree, metrics } = view.renderWithMetrics(data)
    expect(tree).toEqual(view.render(data))
    expect(view.sourceOf(child(tree, 0))).toEqual({ line: 1, column: 53 })

    const reference = compile(source, {
      jsx: true,
      limits: { maxFuel: 5_000, maxMemory: 20_000 },
    }).callWithMetrics("View", [data]).metrics
    expect(metrics).toEqual(reference)
    expect(metrics.fuelUsed).toBeGreaterThan(0)
    expect(metrics.maxFuel).toBe(5_000)
    expect(metrics.maxMemory).toBe(20_000)
    expect(Object.isFrozen(metrics)).toBe(true)
  })

  it("measures stateful renders and keeps render errors", () => {
    const view = compileStatefulView(
      [
        "export const initialState = () => ({ n: 2 })",
        "export const reducer = (state) => state",
        "export const View = (d, state) => <p>{state.n}</p>",
      ].join("\n")
    )
    const { tree, metrics } = view.renderWithMetrics(undefined, { n: 2 })
    expect(element(tree).children).toEqual(["2"])
    expect(metrics.peakMemory).toBeGreaterThan(0)
    expect(() =>
      (view.renderWithMetrics as (data?: unknown) => unknown)()
    ).toThrow(expect.objectContaining({ code: "INVALID_INPUT" }))

    const invalid = compileStatelessView(
      'export const View = () => <BigNumber count="x" />',
      { catalog }
    )
    expect(() => invalid.renderWithMetrics()).toThrow(
      expect.objectContaining({
        code: "INVALID_PROP",
        span: { line: 1, column: 27 },
      })
    )
  })
})
