import { compile } from "@ts0/core"
import { jsxElements, setLiteralProp } from "@ts0/core/source"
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

describe("guest JSX call sites", () => {
  const options = { catalog, jsxCallSites: true }

  it("edits a selected instance independently of its shared definition", () => {
    const source = [
      "function Card(p) { return <p>{p.title}</p> }",
      "export const View = () => <div><Card title='A'/><Card title='B'/></div>",
    ].join("\n")
    const view = compileStatelessView(source, options)
    const tree = view.render()
    const elements = jsxElements(source, { jsx: true })
    const locate = (point: { line: number; column: number }) =>
      elements.find((e) => e.line === point.line && e.column === point.column)!
    const a = view.sourceOf(child(tree, 0))!
    const b = view.sourceOf(child(tree, 1))!
    expect(locate(a)).toBe(locate(b))
    expect(source.slice(locate(b).start, locate(b).end)).toBe(
      "<p>{p.title}</p>"
    )
    const instance = locate(b.callSite!)
    expect(source.slice(instance.start, instance.end)).toBe("<Card title='B'/>")
    expect(Object.isFrozen(b.callSite)).toBe(true)
    const edited = setLiteralProp(instance, "title", "C")
    const updated = compileStatelessView(edited, options).render()
    expect(child(updated, 0).children).toEqual(["A"])
    expect(child(updated, 1).children).toEqual(["C"])
    const plain = compileStatelessView(source, { catalog })
    expect(plain.sourceOf(child(plain.render(), 0))).toEqual({
      line: a.line,
      column: a.column,
    })
    expect(plain.sourceOf(child(tree, 0))).toBeUndefined()
    expect(view.renderWithMetrics().metrics).toEqual(
      plain.renderWithMetrics().metrics
    )
  })

  it("locates mapped, nested, local, captured and member component invocations", () => {
    const source = [
      "function Item(p) { return <p>{p.n}</p> }",
      "function List({ Part }) {",
      "  const UI = { Cell: Part }",
      "  return <div><Part n={0}/>{[1,2].map(n => <Part n={n}/>)}<UI.Cell n={3}/></div>",
      "}",
      "export const View = () => <List Part={Item}/>",
    ].join("\n")
    const view = compileStatelessView(source, options)
    const tree = view.render()
    expect(view.sourceOf(tree)?.callSite).toEqual({
      line: 6,
      column: columnOf(source, 6, "<List"),
    })
    for (const [i, tag] of [
      "<Part n={0}",
      "<Part n={n}",
      "<Part n={n}",
      "<UI.Cell",
    ].entries()) {
      expect(view.sourceOf(child(tree, i))).toEqual({
        line: 1,
        column: columnOf(source, 1, "<p>"),
        callSite: { line: 4, column: columnOf(source, 4, tag) },
      })
    }
  })

  it("tracks creation through recursive and ordinary calls, including a render callback", () => {
    const source = [
      "const shared = <p>module</p>",
      "function Plain() { return <p>helper</p> }",
      "function Shell({ children, draw, n }) {",
      "  if (n) { return <Shell n={0} children={children} draw={draw}/> }",
      "  const own = Plain()",
      "  return <div>{children}{draw()}{own}{own}{shared}</div>",
      "}",
      "export const View = () => <Shell n={1} draw={() => <p>callback</p>}><p>child</p></Shell>",
    ].join("\n")
    const view = compileStatelessView(source, options)
    const tree = view.render()
    const callSite = { line: 4, column: columnOf(source, 4, "<Shell") }
    expect(view.sourceOf(tree)?.callSite).toEqual(callSite)
    expect(view.sourceOf(child(tree, 0))).toEqual({
      line: 8,
      column: columnOf(source, 8, "<p>child"),
    })
    expect(view.sourceOf(child(tree, 1))).toEqual({
      line: 8,
      column: columnOf(source, 8, "<p>callback"),
      callSite,
    })
    for (const i of [2, 3]) {
      expect(view.sourceOf(child(tree, i))).toEqual({
        line: 2,
        column: columnOf(source, 2, "<p>"),
        callSite,
      })
    }
    expect(view.sourceOf(child(tree, 4))).toEqual({
      line: 1,
      column: columnOf(source, 1, "<p>"),
    })
  })

  it("retains a point diagnostic for an imported catalog element inside a guest call", () => {
    const source =
      'function Card() { return <BigNumber count="bad"/> }\nexport const View = () => <Card/>'
    const view = compileStatelessView(source, options)
    try {
      view.render()
      expect.unreachable("expected a catalog error")
    } catch (error) {
      expect(error).toMatchObject({ code: "INVALID_PROP" })
      expect((error as { span: unknown }).span).toEqual({
        line: 1,
        column: columnOf(source, 1, "<BigNumber"),
      })
    }
  })

  it("tracks module and callSite across imported guest modules", () => {
    const badge = "export function Badge({ label }) { return <p>{label}</p> }"
    const card = [
      'import { Badge } from "lib:badge"',
      "export function Card({ label }) { return <div><Badge label={label}/></div> }",
    ].join("\n")
    const entry = [
      'import { Card } from "lib:card"',
      'export const View = () => <Card label="ok"/>',
    ].join("\n")
    const view = compileStatelessView(entry, {
      ...options,
      modules: { "lib:badge": badge, "lib:card": card },
    })
    const tree = view.render()
    expect(view.sourceOf(tree)).toEqual({
      module: "lib:card",
      line: 2,
      column: columnOf(card, 2, "<div>"),
      callSite: { line: 2, column: columnOf(entry, 2, "<Card") },
    })
    expect(view.sourceOf(child(tree, 0))).toEqual({
      module: "lib:badge",
      line: 1,
      column: columnOf(badge, 1, "<p>"),
      callSite: {
        module: "lib:card",
        line: 2,
        column: columnOf(card, 2, "<Badge"),
      },
    })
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

describe("guest library components", () => {
  const source = `import { Box } from "cards"
export const View = data => <Box count={data}><p>entry</p></Box>`
  const library = `export const Box = ({count, children}) =>
  <div><BigNumber count={count}/>{children}</div>`
  const modules = { cards: library }

  it("locates library tags and entry children after catalog admission", () => {
    const view = compileStatelessView(source, { catalog, modules })
    const tree = view.render(3)
    expect(view.modules).toEqual(["cards"])
    expect(view.imports).toEqual([
      { module: catalog.module, name: "BigNumber" },
    ])
    expect(view.sourceOf(tree)).toEqual({ module: "cards", line: 2, column: 3 })
    expect(view.sourceOf(child(tree, 0))).toEqual({
      module: "cards",
      line: 2,
      column: 8,
    })
    expect(view.sourceOf(child(tree, 1))).toEqual({
      line: 2,
      column: columnOf(source, 2, "<p>"),
    })
    expect(
      compileStatelessView(source, { catalog, modules }).sourceOf(tree)
    ).toBeUndefined()
    expect(() => view.render("bad")).toThrowError(
      expect.objectContaining({ span: { module: "cards", line: 2, column: 8 } })
    )
  })

  it("attributes guest-result conversion errors to the innermost JSX source", () => {
    const view = compileStatelessView(source, {
      catalog,
      modules: {
        cards: "export const Box = () =>\n  <BigNumber count={() => 0}/>",
      },
    })
    expect(() => view.render(1)).toThrowError(
      expect.objectContaining({
        code: "UNSAFE_DATA",
        phase: "guest-result",
        span: { module: "cards", line: 2, column: 3 },
      })
    )
    const entryChild = source.replace(
      "<p>entry</p>",
      "<BigNumber count={() => 0}/>"
    )
    expect(() =>
      compileStatelessView(entryChild, { catalog, modules }).render(1)
    ).toThrowError(
      expect.objectContaining({
        code: "UNSAFE_DATA",
        span: { line: 2, column: columnOf(entryChild, 2, "<BigNumber") },
      })
    )
  })

  it("enforces catalog grants across modules and admits stateful library components", () => {
    const stateful =
      source +
      "\nexport const initialState = () => 0; export const reducer = state => state"
    const view = compileTsxView(stateful, { catalog, modules })
    expect(view.initialState?.()).toBe(0)
    expect(view.render(2, 0)).toEqual(
      compileStatelessView(source, { catalog, modules }).render(2)
    )
    expect(() =>
      compileTsxView(stateful, {
        catalog,
        modules: {
          cards:
            library +
            '\nimport { read } from "svc"; const other = () => read()',
        },
        extraImports: { svc: { read: () => 0 } },
      })
    ).toThrowError(expect.objectContaining({ code: "UNKNOWN_IMPORT" }))
    expect(() =>
      compileTsxView(source, {
        catalog,
        modules: { [catalog.module]: library },
      })
    ).toThrowError(expect.objectContaining({ code: "INVALID_INPUT" }))
  })
})
