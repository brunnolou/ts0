import { compile } from "@ts0/core"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import {
  CatalogError,
  defineCatalog,
  prop,
  SectionStream,
} from "../src/index.js"
import { catalogErrorNodes } from "../src/types.js"
import { compileStatelessView as compileTsxView } from "./compile-stateless-view.js"

const catalog = defineCatalog({
  components: {
    Card: {
      props: {
        title: prop.string(),
        onPress: prop.optional(prop.command(["approve"])),
      },
      children: { allowed: ["Item"] },
    },
    Item: {},
    Other: {},
  },
  commands: { approve: { payload: { id: prop.number() } } },
})

describe("catalog admission", () => {
  it.each([
    [
      '<Card subtitle="x" />',
      "INVALID_PROP",
      '<Card>: unknown prop "subtitle". Allowed props: title, onPress.',
    ],
    ["<Card />", "INVALID_PROP", '<Card>: missing required prop "title".'],
    [
      '<Card title="x" dangerouslySetInnerHTML={{__html: "x"}} />',
      "INVALID_PROP",
      '<Card>: prop "dangerouslySetInnerHTML" is forbidden.',
    ],
    [
      '<Card title="x" onPress={{type: "other"}} />',
      "UNKNOWN_COMMAND",
      '<Card>: unknown or disallowed command "other". Allowed commands: "approve".',
    ],
    [
      '<Card title="x" onPress={{type: "approve", payload: {id: "x"}}} />',
      "INVALID_PROP",
      'invalid value for prop "id": Expected a finite number. Write {10}, not "10".',
    ],
    [
      '<Card title="x"><Other /></Card>',
      "INVALID_PROP",
      '<Card>: child "Other" is not allowed. Allowed children: Item.',
    ],
  ])("rejects %s along each admission path", (element, code, message) => {
    const source = `export const View = () =>\n  ${element}`
    const expected = { code, message }
    const local = compileTsxView(source, { catalog })
    expect(() => local.render()).toThrow(
      expect.objectContaining({
        ...expected,
        span: { line: 2, column: 3 },
      })
    )
    const foreign = compile(source, {
      jsx: true,
      imports: { "@ui": catalog.imports },
      implicitImports: { "@ui": ["Card", "Other"] },
    }).call("View")
    const serialized = JSON.stringify(foreign)
    expect(() => catalog.validateTree(foreign)).toThrow(
      expect.objectContaining({ ...expected, span: undefined })
    )
    for (const [view, data] of [
      [`export const View = () => ({ ...${element} })`, undefined],
      [`export const View = () => (${serialized})`, undefined],
      ["export const View = node => node", foreign],
    ] as const) {
      expect(() => compileTsxView(view, { catalog }).render(data)).toThrow(
        expect.objectContaining({ ...expected, span: undefined })
      )
    }

    const component = vi.fn(() => "Rendered")
    const tree: unknown = JSON.parse(serialized)
    expect(() => catalog.validateTree(tree)).toThrow(
      expect.objectContaining({ ...expected, span: undefined })
    )
    expect(
      renderToStaticMarkup(
        createElement(SectionStream, {
          catalog,
          slots: ["main"],
          stream: [],
          initialSlots: new Map([["main", { tree }]]),
          components: { Card: component, Item: component, Other: component },
          errorFallback: "Rejected",
        })
      )
    ).toBe("Rejected")
    expect(component).not.toHaveBeenCalled()
  })

  it("allows host reads of frozen raw JSX before rejecting the returned tree", () => {
    const observe = vi.fn((node) => {
      expect(Object.isFrozen(node)).toBe(true)
      expect(node).toEqual({ type: "Card", props: {}, children: [] })
      return node
    })
    const source = `import { observe } from "host"
export function View() {
  const invalid = <Card />
  return observe(invalid)
}`
    const view = compileTsxView(source, {
      catalog,
      extraImports: { host: { observe } },
    })
    expect(() => view.render()).toThrow(
      expect.objectContaining({
        message: '<Card>: missing required prop "title".',
        span: { line: 3, column: 19 },
      })
    )
    expect(observe).toHaveBeenCalledTimes(1)
  })

  it("points at the alias and checks parent props before descending", () => {
    const view = compileTsxView(
      `import { Card as Tile } from "@ui"
export const View = () =>
  <Tile><Item extra="bad" /></Tile>`,
      { catalog }
    )
    expect(() => view.render()).toThrow(
      expect.objectContaining({
        message: '<Card>: missing required prop "title".',
        span: { line: 3, column: 3 },
      })
    )
  })

  it("keeps a catalog child's position through an intrinsic and a fragment", () => {
    const mixed = defineCatalog({
      components: { div: { children: true }, Item: {} },
    })
    const view = compileTsxView(
      'export const View = () =>\n  <div><><Item extra="bad" /></></div>',
      { catalog: mixed }
    )
    expect(() => view.render()).toThrow(
      expect.objectContaining({
        message: '[0] [0] <Item>: unknown prop "extra". Allowed props: none.',
        span: { line: 2, column: 10 },
      })
    )
  })

  it.each([
    ["a fragment with an invalid descriptor", "<>{{}}</>", "UNSAFE_TREE", 3],
    ["a fragment with oversized text", "<>123456789</>", "TEXT_LIMIT", 3],
    [
      "an intrinsic with an invalid descriptor",
      "<div>{{}}</div>",
      "UNSAFE_TREE",
      9,
    ],
    [
      "an intrinsic with oversized text",
      "<div>123456789</div>",
      "TEXT_LIMIT",
      9,
    ],
  ])(
    "reports the nearest original element site for %s",
    (_, child, code, column) => {
      const mixed = defineCatalog({
        components: { Card: { children: true }, div: { children: true } },
        limits: { maxTextLength: 8 },
      })
      const view = compileTsxView(
        `export const View = () =>\n  <Card>${child}</Card>`,
        { catalog: mixed }
      )
      expect(() => view.render()).toThrow(
        expect.objectContaining({ code, span: { line: 2, column } })
      )
    }
  )

  it("finds the nearest owner from the current program", () => {
    const mixed = defineCatalog({
      components: { Card: { children: true }, Item: { children: true } },
      limits: { maxTextLength: 8 },
    })
    const foreign = compile(
      "export const View = () =>\n\n  <Item>123456789</Item>",
      {
        jsx: true,
        imports: { ui: mixed.imports },
        implicitImports: { ui: ["Item"] },
      }
    ).call("View")
    const view = compileTsxView(
      "export const View = (child) =>\n  <Card><Item>{child}</Item></Card>",
      { catalog: mixed }
    )
    expect(() => view.render(foreign)).toThrow(
      expect.objectContaining({
        code: "TEXT_LIMIT",
        span: { line: 2, column: 9 },
      })
    )
  })

  it("records the enclosing descriptors when direct catalog validation rejects a cycle", () => {
    const mixed = defineCatalog({
      components: { Card: { children: true }, div: { children: true } },
    })
    const card = { type: "Card", props: {}, children: [] as unknown[] }
    const div = { type: "div", props: {}, children: [card] }
    card.children.push(div)
    try {
      mixed.validateTree(card)
      expect.unreachable("Expected validation to reject the cycle.")
    } catch (error) {
      if (!(error instanceof CatalogError)) {
        throw error
      }
      expect(error).toMatchObject({
        code: "UNSAFE_TREE",
        message: "[0] Cyclic tree data is forbidden.",
        span: undefined,
      })
      expect(catalogErrorNodes.get(error)).toEqual([div, card])
    }
  })

  it("reports the intrinsic position when its prop schema returns a cycle", () => {
    const cycle: Record<string, unknown> = {}
    cycle.self = cycle
    const mixed = defineCatalog({
      components: {
        Card: { children: true },
        div: { props: { value: () => cycle } },
      },
    })
    const view = compileTsxView(
      'export const View = () =>\n  <Card><div value="x" /></Card>',
      { catalog: mixed }
    )
    expect(() => view.render()).toThrow(
      expect.objectContaining({
        code: "UNSAFE_TREE",
        message: "[0] Cyclic tree data is forbidden.",
        span: { line: 2, column: 9 },
      })
    )
  })

  it("uses the position of an original descendant even when its parent is copied", () => {
    const source = `export const View = () =>
  ({ ...<Card title="x"><Item extra="bad" /></Card> })`
    const view = compileTsxView(source, { catalog })
    expect(() => view.render()).toThrow(
      expect.objectContaining({
        message: '[0] <Item>: unknown prop "extra". Allowed props: none.',
        span: { line: 2, column: source.split("\n")[1]!.indexOf("<Item") + 1 },
      })
    )
    const valid = compileTsxView(
      'export const View = () => ({ ...<Card title="x"><Item /></Card> })',
      { catalog }
    )
    expect(valid.render()).toMatchObject({
      type: "Card",
      children: [{ type: "Item" }],
    })
  })

  it("admits descriptor-valued props as data until a host interprets them as trees", () => {
    const code = defineCatalog({
      components: { Code: { props: { body: (input) => input } } },
    })
    const imported = compileTsxView(
      'import { Card } from "otherwise"\nexport const View = () => <Code body={<Card />} />',
      { catalog: code, extraImports: { otherwise: { Card: "Card" } } }
    )
    const tree = imported.render()
    expect(tree).toMatchObject({
      type: "Code",
      props: { body: { type: "Card" } },
    })
    expect(() =>
      catalog.validateTree(
        typeof tree === "object" && tree?.type === "Code"
          ? tree.props.body
          : undefined
      )
    ).toThrow(
      expect.objectContaining({
        message: '<Card>: missing required prop "title".',
        span: undefined,
      })
    )
  })

  it.each([
    [
      "key",
      { invalid: true },
      "The JSX key must be a string or finite number.",
      'key="ok"',
    ],
    ["href", "javascript:void(0)", "Unsafe URL.", "[0]"],
  ])(
    "checks a transformed intrinsic %s before admission",
    (propName, output, detail, at) => {
      const transformed = defineCatalog({
        components: { a: { props: { [propName]: () => output } } },
      })
      const view = compileTsxView(
        `export const View = () => <><a ${propName}="ok" /></>`,
        {
          catalog: transformed,
        }
      )
      expect(() => view.render()).toThrow(
        expect.objectContaining({
          message: `${at} <a>: invalid value for prop "${propName}": ${detail}`,
          span: { line: 1, column: 29 },
        })
      )
    }
  )
})
