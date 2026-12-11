import { createElement, isValidElement } from "react"
import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import {
  CatalogError,
  defineCatalog,
  formatRenderError,
  prop,
  renderTree,
  Ts0View,
} from "../src/index.js"
import { compileStatelessView as compileTsxView } from "./compile-stateless-view.js"

const catalog = defineCatalog({
  components: {
    Text: { children: true },
    Button: { children: true, props: { onPress: prop.command(["approve"]) } },
    span: { children: true, props: { "aria-label": prop.string() } },
  },
  commands: { approve: { payload: { id: prop.number() } } },
})
const Text = ({ children }: { children?: ReactNode }) =>
  createElement("strong", null, children)
function Button({
  onPress,
  children,
}: {
  onPress: () => void
  children?: ReactNode
}) {
  return createElement("button", { onClick: onPress }, children)
}
const components = { Text, Button, span: "span" } as const

describe("compileTsxView", () => {
  it("renders missing JSX children as empty across host components and fragments", () => {
    const inferred = compileTsxView(
      "export const View = (d) => <><Text>Hi {d.missing}</Text>Bye {d.missing}<Text>{d.show ? <Text>Shown</Text> : undefined}</Text></>",
      { catalog }
    )
    expect(
      renderToStaticMarkup(renderTree(inferred.render({}), components))
    ).toBe("<strong>Hi </strong>Bye <strong></strong>")
    expect(
      renderToStaticMarkup(
        renderTree(inferred.render({ show: true }), components)
      )
    ).toContain("<strong><strong>Shown</strong></strong>")
  })

  it("drops undefined entries from mapped JSX children like null", () => {
    const catalog = defineCatalog({
      components: {
        List: { children: true },
        Item: { props: { n: prop.number() } },
      },
    })
    const source = `
      export const View = (d: { xs: number[] }) =>
        <List>{d.xs.map(n => n > 1 ? <Item n={n} /> : undefined)}</List>
    `
    const data = { xs: [1, 2, 3] }
    const view = compileTsxView(source, { catalog })
    const expected = compileTsxView(source.replace("undefined", "null"), {
      catalog,
    })
    expect(view.render(data)).toEqual(expected.render(data))
    expect(view.render(data)).toMatchObject({
      type: "List",
      children: [
        { type: "Item", props: { n: 2 } },
        { type: "Item", props: { n: 3 } },
      ],
    })
  })

  it("reports the original catalog message and opening tag span in final validation", () => {
    const source = 'export const View = () => <Button subtitle="oops" />'
    const view = compileTsxView(source, { catalog })
    expect(() => view.render()).toThrow(
      expect.objectContaining({
        code: "INVALID_PROP",
        message: '<Button>: unknown prop "subtitle". Allowed props: onPress.',
        span: { line: 1, column: source.indexOf("<Button") + 1 },
      })
    )
  })

  it("reports the guest span instead of a span supplied by a custom schema", () => {
    const provided = new CatalogError("INVALID_PROP", "From a child", {
      line: 3,
      column: 7,
    })
    const custom = defineCatalog({
      components: {
        Card: {
          props: {
            title: () => {
              throw provided
            },
          },
        },
      },
    })
    const view = compileTsxView(
      'export const View = () => <Card title="x" />',
      {
        catalog: custom,
      }
    )
    expect(() => view.render()).toThrow(
      expect.objectContaining({
        code: provided.code,
        message:
          '<Card>: invalid value for prop "title": The schema rejected the value.',
        span: { line: 1, column: 27 },
      })
    )
  })

  it("preserves thenable identity through a callable extra import", () => {
    const thenable = Promise.resolve()
    const view = compileTsxView(
      'import { Button } from "custom"; export const View = () => <Button />',
      {
        catalog,
        extraImports: {
          custom: {
            Button() {
              throw thenable
            },
          },
        },
      }
    )
    try {
      view.render()
      expect.unreachable("Expected the thrown thenable.")
    } catch (error) {
      expect(error).toBe(thenable)
    }
  })

  it("validates returned descriptors once and skips discarded JSX", () => {
    const title = vi.fn((value) => String(value).toUpperCase())
    const custom = defineCatalog({ components: { Card: { props: { title } } } })
    const view = compileTsxView(
      `export function View(duplicate) {
        const discarded = <Card />
        const node = <Card title="day" />
        return duplicate ? [node, node] : node
      }`,
      { catalog: custom }
    )
    expect(view.render()).toMatchObject({
      type: "Card",
      props: { title: "DAY" },
    })
    expect(title).toHaveBeenCalledExactlyOnceWith("day")
    title.mockClear()
    expect(view.render(true)).toMatchObject({
      children: [{ props: { title: "DAY" } }, { props: { title: "DAY" } }],
    })
    expect(title).toHaveBeenCalledTimes(2)
  })

  it("uses implicit bindings along with partial imports and guest shadowing", () => {
    const mixed = defineCatalog({
      components: {
        Card: { children: true },
        Text: { children: true },
        Badge: { children: true },
        Unused: {},
      },
    })
    const source = `
      import { Badge } from "@ui"
      const Text = () => "guest text"
      function Card() { return "guest card" }
      export const View = () => <Badge><Card /><Text /></Badge>
    `
    const shadowed = compileTsxView(source, { catalog: mixed })
    expect(shadowed.render()).toMatchObject({
      type: "Badge",
      children: ["guest card", "guest text"],
    })
    expect(shadowed.imports).toEqual([{ module: "@ui", name: "Badge" }])

    const partial =
      'import { Card } from "@ui"\nexport const View = () => <Card><Text>Hi</Text></Card>'
    const view = compileTsxView(partial, { catalog: mixed })
    expect(view.imports).toEqual([
      { module: "@ui", name: "Card" },
      { module: "@ui", name: "Text" },
    ])
    expect(view.render()).toMatchObject({
      type: "Card",
      children: [{ type: "Text", children: ["Hi"] }],
    })
    expect(() =>
      compileTsxView(partial, { catalog: mixed, autoImport: false })
    ).toThrow(
      expect.objectContaining({
        code: "UNKNOWN_IDENTIFIER",
        span: { line: 2, column: partial.split("\n")[1]!.indexOf("Text") + 1 },
      })
    )
  })

  it("reports catalog errors at the nearest uppercase JSX call site", () => {
    const components = defineCatalog({
      components: {
        Panel: { children: { allowed: ["Item"] } },
        Item: { props: { count: prop.number() } },
        Leaf: {},
      },
    })
    const raw =
      'export const View = () =>\n  <Panel>\n    <Item count="invalid" />\n  </Panel>'
    const explicit = 'import { Panel, Item } from "@ui"\n' + raw
    for (const [source, line] of [
      [raw, 3],
      [explicit, 4],
    ] as const) {
      const render = compileTsxView(source, { catalog: components }).render
      try {
        render()
        expect.unreachable("Expected an invalid-prop error")
      } catch (error) {
        expect(error).toBeInstanceOf(CatalogError)
        expect(formatRenderError(error)).toMatchObject({
          code: "INVALID_PROP",
          category: "catalog",
          span: { line, column: 5 },
        })
      }
    }

    expect(() =>
      compileTsxView("export const View = () =>\n  <Panel><Leaf /></Panel>", {
        catalog: components,
      }).render()
    ).toThrow(
      expect.objectContaining({
        code: "INVALID_PROP",
        span: { line: 2, column: 3 },
      })
    )
  })

  it("validates copied descriptors with guest-supplied props", () => {
    const view = compileTsxView(
      'export const View = () => {\n  const button = <Button onPress={{type: "approve", payload: {id: 1}}} />\n  return { ...button, props: { onPress: { type: "unknown" } } }\n}',
      { catalog }
    )
    expect(() => view.render()).toThrow(
      expect.objectContaining({ code: "UNKNOWN_COMMAND", span: undefined })
    )
  })

  it("compiles once and re-executes native TSX with changed data", () => {
    const view = compileTsxView(
      `export const View = (data: {value: number}) =>
      <><Text>Value {data.value}</Text><span aria-label="count">{data.value}</span></>`,
      { catalog }
    )
    expect(view.exports).toEqual(["View"])
    expect(view.imports).toEqual([{ module: "@ui", name: "Text" }])
    expect(
      renderToStaticMarkup(
        createElement(Ts0View, { view, data: { value: 3 }, components })
      )
    ).toBe('<strong>Value 3</strong><span aria-label="count">3</span>')
    expect(
      renderToStaticMarkup(
        createElement(Ts0View, { view, data: { value: 12 }, components })
      )
    ).toBe('<strong>Value 12</strong><span aria-label="count">12</span>')
    const rendersPerMs = () => {
      const start = performance.now()
      for (let value = 0; value < 32; value++) {
        view.render({ value })
      }
      return (performance.now() - start) / 32
    }
    // The fastest of five loops keeps a GC pause or a busy runner from failing
    // the bound. Here a render measures 0.04 ms idle and 0.10 ms with twelve
    // competing processes, so 0.4 ms still catches a tenfold regression.
    expect(
      Math.min(
        rendersPerMs(),
        rendersPerMs(),
        rendersPerMs(),
        rendersPerMs(),
        rendersPerMs()
      )
    ).toBeLessThan(0.4)
  })

  it("preserves explicit catalog imports, aliases, and extra capabilities", () => {
    const view = compileTsxView(
      `
      /* prefix */
      import { Text as Label } from '\\x40ui'
      import { scale } from "data-tools"
      export const Main = () => <Label>{scale(4)}</Label>
    `,
      {
        catalog,
        exportName: "Main",
        extraImports: { "data-tools": { scale: (n) => Number(n) * 2 } },
      }
    )
    expect(view.imports).toEqual([
      { module: "@ui", name: "Text" },
      { module: "data-tools", name: "scale" },
    ])
    expect(renderToStaticMarkup(renderTree(view.render(), components))).toBe(
      "<strong>8</strong>"
    )
    expect(() =>
      compileTsxView("export const View = () => <Text />", {
        catalog,
        autoImport: false,
      })
    ).toThrow(expect.objectContaining({ code: "UNKNOWN_IDENTIFIER" }))
    const comment =
      '// import { Text } from "@ui"\nexport const View = () => <Text>Works</Text>'
    expect(compileTsxView(comment, { catalog }).render()).toMatchObject({
      type: "Text",
    })
  })

  it("keeps compilation and execution spans relative to the raw TSX", () => {
    expect(() =>
      compileTsxView("export const View = () =>\n  <Text>{missing}</Text>", {
        catalog,
      })
    ).toThrow(
      expect.objectContaining({
        code: "UNKNOWN_IDENTIFIER",
        span: { line: 2, column: 10 },
      })
    )
    const view = compileTsxView(
      "export const View = () =>\n  <Text>{1 / 0}</Text>",
      { catalog }
    )
    expect(() => view.render()).toThrow(
      expect.objectContaining({
        code: "NON_FINITE_NUMBER",
        span: { line: 2, column: 3 },
      })
    )
    try {
      compileTsxView("export const Other = () => <Text />", { catalog })
    } catch (error) {
      expect(formatRenderError(error)).toMatchObject({
        code: "MISSING_EXPORT",
        category: "binding",
      })
    }
  })

  it.each([
    'import type { TextProps } from "@ui"',
    'import { type TextProps } from "@ui"',
    'import { type TextProps as Props, type ButtonProps } from "@ui"',
    'import {} from "@ui"',
    'import { type TextProps, Text } from "@ui"',
    'import type { Foo } from "@ui"\nimport { Text } from "@ui"',
  ])("recognizes catalog value imports following %s", (header) => {
    const view = compileTsxView(
      `${header}\nexport const View = () => <Text>Hi</Text>`,
      { catalog }
    )
    expect(renderToStaticMarkup(renderTree(view.render(), components))).toBe(
      "<strong>Hi</strong>"
    )
  })

  it.each(["type", "type as Alias"])(
    "keeps %s as a value import",
    (specifier) => {
      const types = defineCatalog({
        components: { Text: { children: true }, type: {} },
      })
      expect(
        compileTsxView(
          `import { ${specifier} } from "@ui"\nexport const View = () => <Text />`,
          { catalog: types }
        ).imports
      ).toEqual([{ module: "@ui", name: "Text" }])
    }
  )

  it("bridges only catalog-validated command fields to trusted React callbacks", () => {
    const view = compileTsxView(
      `
      export const View = (data) =>
        <Button onPress={{type: "approve", payload: {id: data.id}}}>Approve</Button>
    `,
      { catalog }
    )
    type ButtonProps = Parameters<typeof Button>[0]
    const onCommand = vi.fn()
    const tree = view.render({ id: 7 })
    const element = renderTree(tree, components, { onCommand })
    if (!isValidElement<ButtonProps>(element)) {
      throw new Error("Expected a React element.")
    }
    expect(renderToStaticMarkup(element)).toBe("<button>Approve</button>")
    expect(onCommand).not.toHaveBeenCalled()
    element.props.onPress()
    expect(onCommand).toHaveBeenCalledExactlyOnceWith(
      { type: "approve", payload: { id: 7 } },
      { node: tree, prop: "onPress" }
    )
    expect(() => renderTree(tree, {} as typeof components)).toThrow(
      expect.objectContaining({ code: "UNKNOWN_COMPONENT" })
    )
    const closure = compileTsxView(
      'export const View = () => <Button onPress={() => "bad"} />',
      { catalog }
    )
    expect(() => closure.render()).toThrow(
      expect.objectContaining({ code: "UNSAFE_DATA" })
    )
  })

  it("renders a fallback on the server when tree validation fails", () => {
    const view = compileTsxView("export const View = () => <iframe />", {
      catalog,
    })
    expect(
      renderToStaticMarkup(
        createElement(Ts0View, {
          view,
          components,
          fallback: createElement("p", null, "Unavailable"),
        })
      )
    ).toBe("<p>Unavailable</p>")
  })
})
