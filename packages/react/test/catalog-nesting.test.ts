import { compile } from "@ts0/core"
import { describe, expect, it } from "vitest"
import { defineCatalog } from "../src/index.js"
import { compileStatelessView as compileTsxView } from "./compile-stateless-view.js"

const catalog = defineCatalog({
  components: {
    Wrapper: { children: true },
    Text: { children: true },
  },
})

describe("nested catalog JSX", () => {
  it("checks each occurrence against its own ancestors", () => {
    const parents = ["Root", "Alternative"]
    const placement = defineCatalog({
      components: {
        Root: { children: true },
        Alternative: { children: true },
        Part: { within: parents },
      },
    })
    parents.push("Part")
    const view = compileTsxView(
      `export function View(misplaced) {
        const part = <Part />
        return [
          <Root><Root>{part}</Root><>{[[part]]}</></Root>,
          <Alternative>{part}</Alternative>,
          misplaced && part,
        ]
      }`,
      { catalog: placement }
    )
    expect(view.render(false)).toMatchObject({
      children: [{ type: "Root" }, { type: "Alternative" }],
    })
    expect(() => view.render(true)).toThrow(
      expect.objectContaining({
        code: "MISPLACED_COMPONENT",
        message: expect.stringContaining("Root, Alternative"),
      })
    )
  })

  it("counts repeated child occurrences independently at the renderable node limit", () => {
    const limited = defineCatalog({
      components: { Text: {} },
      limits: { maxNodes: 2 },
    })
    const view = compileTsxView(
      `
      export function View(extra) {
        const node = <Text />
        return extra ? [node, node, node] : [node, node]
      }
    `,
      { catalog: limited }
    )
    expect(view.render(false)).toMatchObject({
      type: null,
      children: [{ type: "Text" }, { type: "Text" }],
    })
    expect(() => view.render(true)).toThrow(
      expect.objectContaining({
        code: "NODE_LIMIT",
        message: "Tree exceeds the catalog node limit.",
      })
    )
  })

  it("charges array wrappers and ignored values against the structural visit limit", () => {
    const limited = defineCatalog({ components: {}, limits: { maxNodes: 1 } })
    expect(limited.validateTree(Array(31).fill(false))).toBeNull()
    expect(() => limited.validateTree(Array(32).fill(false))).toThrow(
      expect.objectContaining({ code: "NODE_LIMIT" })
    )
  })

  it("counts nested child arrays at their final depth before normalization", () => {
    const source =
      'export const View = () => <Panel><Panel>{[[["hi"]]]}</Panel></Panel>'
    const atDepth = (maxDepth: number) =>
      compileTsxView(source, {
        catalog: defineCatalog({
          components: { Panel: { children: true } },
          limits: { maxDepth },
        }),
      })
    expect(atDepth(5).render()).toMatchObject({
      type: "Panel",
      children: [{ type: "Panel", children: ["hi"] }],
    })
    for (const limit of [4, 3]) {
      expect(() => atDepth(limit).render()).toThrow(
        expect.objectContaining({
          code: "DEPTH_LIMIT",
          message: "[0] Tree exceeds the catalog depth limit.",
        })
      )
    }
  })

  it("charges the same memory per wrapper around small and large trees", () => {
    function memory(leaves: number, depth: number): number {
      const body =
        "<Wrapper>" + "<Text>leaf</Text>".repeat(leaves) + "</Wrapper>"
      const wrapped =
        "<Wrapper>".repeat(depth) + body + "</Wrapper>".repeat(depth)
      const program = compile(`export const View = () => ${wrapped}`, {
        jsx: true,
        imports: { "@ui": catalog.imports },
        implicitImports: { "@ui": ["Wrapper", "Text"] },
      })
      const { value, metrics } = program.callWithMetrics("View")
      expect(catalog.validateTree(value)).toMatchObject({ type: "Wrapper" })
      return metrics.peakMemory
    }

    const smallDelta = memory(20, 6) - memory(20, 0)
    const largeDelta = memory(200, 6) - memory(200, 0)
    expect(largeDelta).toBe(smallDelta)
    expect(largeDelta).toBeGreaterThan(0)
  })

  it("reuses engine props and children while giving schemas a frozen snapshot", () => {
    let runs = 0
    const objects = defineCatalog({
      components: {
        Wrapper: { children: true },
        Card: {
          props: {
            data(value) {
              runs++
              expect(Object.getPrototypeOf(value)).toBeNull()
              expect(Object.isFrozen(value)).toBe(true)
              return value
            },
          },
        },
      },
    })
    const program = compile(
      `export function View() {
        const data = { value: "guest prop" }
        const child = <Card data={data} />
        const parent = <Wrapper>{child}</Wrapper>
        return { childShared: child === parent.children[0], propShared: data === child.props.data }
      }`,
      {
        jsx: true,
        imports: { "@ui": objects.imports },
        implicitImports: { "@ui": ["Wrapper", "Card"] },
      }
    )
    expect(program.call("View")).toEqual({
      childShared: true,
      propShared: true,
    })
    expect(runs).toBe(0)
    compileTsxView("export const View = () => <Card data={{ n: 1 }} />", {
      catalog: objects,
    }).render()
    expect(runs).toBe(1)
  })

  it("copies direct host data even when it is already deeply frozen", () => {
    const mutable = { type: "Text", props: {}, children: ["original"] }
    const frozen = Object.freeze({
      type: "Text",
      props: Object.freeze({}),
      children: Object.freeze(["frozen"]),
    })
    const result = catalog.validateTree({
      type: "Wrapper",
      props: {},
      children: [mutable, frozen],
    })
    mutable.children.push("changed")
    expect(result).toMatchObject({
      children: [
        { type: "Text", children: ["original"] },
        { type: "Text", children: ["frozen"] },
      ],
    })
    const children = (result as { children: readonly unknown[] }).children
    expect(children[0]).not.toBe(mutable)
    expect(children[1]).not.toBe(frozen)
    expect(() =>
      catalog.validateTree({
        type: "Wrapper",
        props: {},
        children: [
          Object.freeze({
            type: "Text",
            props: Object.freeze({}),
            children: Object.freeze(["bad\0text"]),
          }),
        ],
      })
    ).toThrow(expect.objectContaining({ code: "UNSAFE_TREE" }))
  })

  it.each([
    ['{ type: "Missing", props: {}, children: [] }', "UNKNOWN_COMPONENT"],
    ["{ ...<Text />, props: { forbidden: true } }", "INVALID_PROP"],
  ])(
    "reports the wrapper position for an invalid guest descriptor",
    (child, code) => {
      const view = compileTsxView(
        `export const View = () => <Wrapper>{${child}}</Wrapper>`,
        { catalog }
      )
      expect(() => view.render()).toThrow(
        expect.objectContaining({ code, span: { line: 1, column: 27 } })
      )
    }
  )

  it.each([
    ['{ ["bad\\0key"]: 1 }', "[]", "UNSAFE_TREE"],
    ["{}", '["123456789"]', "TEXT_LIMIT"],
    [
      `{${Array.from({ length: 32 }, (_, i) => `k${i}: 0`).join(",")}}`,
      "[]",
      "NODE_LIMIT",
    ],
    ["{}", `[${Array(32).fill("0").join(",")}]`, "NODE_LIMIT"],
  ])(
    "enforces catalog limits on engine-owned data",
    (props, children, code) => {
      const limited = defineCatalog({
        components: { Wrapper: { children: true } },
        limits: { maxNodes: code === "TEXT_LIMIT" ? 3 : 2, maxTextLength: 8 },
      })
      const program = compile(
        `export const Tree = () => ({ type: "Wrapper", props: ${props}, children: ${children} })`
      )
      const raw = program.call("Tree")
      const view = compileTsxView(
        "export const View = (child) => <Wrapper>{child}</Wrapper>",
        { catalog: limited }
      )
      const error = expect.objectContaining({ code })
      expect(() => view.render(raw)).toThrow(error)
      expect(() => limited.validateTree(raw)).toThrow(error)
    }
  )

  it.each([
    [{ maxDepth: 3 }, "[[child]]", "DEPTH_LIMIT"],
    [
      { maxNodes: 1 },
      "[child, child, child, child, child, child, child]",
      "NODE_LIMIT",
    ],
  ])(
    "charges each returned occurrence against final catalog limits",
    (limits, children, code) => {
      const limited = defineCatalog({
        limits,
        components: { Wrapper: { children: true } },
      })
      const view = compileTsxView(
        `export function View() {
        const child = { type: "Wrapper", props: {}, children: ["leaf"] }
        const checked = <Wrapper>{child}</Wrapper>
        return <Wrapper>{${children}}</Wrapper>
      }`,
        { catalog: limited }
      )
      expect(() => view.render()).toThrow(
        expect.objectContaining({
          code,
          span: { line: 4, column: 16 },
        })
      )
    }
  )
})
