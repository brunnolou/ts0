import { describe, expect, it } from "vitest"
import { compile } from "../src/index.js"
import { jsxLiterals, replaceLiteral } from "../src/source.js"

const tsx = { jsx: true }

describe("jsxLiterals", () => {
  it("collects direct literals in source order, including guest calls and nested fragments", () => {
    const source = [
      "function Stat(p) { return p.label }",
      "export const View = (p) => <>root{1}<div>",
      '  <Stat label="x&amp;y" open {...p} children={null} />',
      '  <UI.Card n={-1} visible={false} title={"ok"}>{42}{true}{null}{"s"}</UI.Card>',
      '  <>Hi &amp; bye{p.n}{1+2}{("x")}{`x`}{undefined}{NaN}{Infinity}</>',
      "</div></>",
    ].join("\r\n")
    const all = jsxLiterals(source, tsx)
    expect(Object.isFrozen(all)).toBe(true)
    expect(
      all.map((l) => [
        l.element.name,
        l.key ?? l.kind,
        l.value,
        source.slice(l.start, l.end),
      ])
    ).toEqual([
      ["Stat", "label", "x&y", '"x&amp;y"'],
      ["Stat", "children", null, "{null}"],
      ["UI.Card", "n", -1, "{-1}"],
      ["UI.Card", "visible", false, "{false}"],
      ["UI.Card", "title", "ok", '{"ok"}'],
      ["UI.Card", "child", 42, "{42}"],
      ["UI.Card", "child", true, "{true}"],
      ["UI.Card", "child", null, "{null}"],
      ["UI.Card", "child", "s", '{"s"}'],
      ["div", "child", "Hi & bye", "Hi &amp; bye"],
    ])
  })

  it("leaves a fragment inside an expression to no element", () => {
    const source =
      "export const View = (p) => <p>{p.on ? <>42</> : p.n}<b a={<>x</>} /></p>"
    expect(jsxLiterals(source, tsx)).toEqual([])
  })

  it("matches the rendered opening positions for intrinsic and imported elements", () => {
    const source =
      'import { Card } from "ui"\u2028export const View = () => <div p="🪴"><Card n={2}/></div>'
    const program = compile(source, {
      jsx: true,
      imports: { ui: { Card: "card" } },
    })
    const root = program.call("View") as { children: object[] }
    const literals = jsxLiterals(source, tsx)
    for (const [i, node] of [root, root.children[0]!].entries()) {
      expect(literals[i]!.element).toMatchObject(program.jsxElementSpan(node)!)
    }
  })

  it("uses the compiler's input, scan and parse errors", () => {
    for (const [source, options] of [
      ["export const View = () => <div />", { jsx: false }],
      [
        "export const View = () => <div />",
        { jsx: true, limits: { maxSourceLength: 1 } },
      ],
      ["export const View = () => <div x={} />", { jsx: true }],
    ] as const) {
      let failure: unknown
      try {
        compile(source, options)
      } catch (e) {
        failure = e
      }
      expect(failure).toBeInstanceOf(Error)
      expect(() => jsxLiterals(source, options)).toThrow(failure as Error)
    }
  })

  it("validates options at the boundary, like compile", () => {
    let read = false
    const getter = {
      get jsx() {
        read = true
        return true
      },
    }
    for (const options of [null, 1, [], getter]) {
      expect(() =>
        jsxLiterals("<p>x</p>", options as unknown as { jsx: boolean })
      ).toThrow(expect.objectContaining({ code: "INVALID_INPUT" }))
    }
    expect(read).toBe(false)
    expect(jsxLiterals("export const x = 1")).toEqual([])
  })
})

describe("replaceLiteral", () => {
  const values = [
    "{",
    "}",
    "<",
    ">",
    "&",
    "&lt;b&gt;",
    '"',
    "'",
    "\\",
    "${",
    "a\nb",
    " x",
    "x ",
    "",
    "\u202e",
    "a\tb",
    "\u2028",
    "\u2029",
    -0,
    1e21,
    true,
    null,
  ] as const
  it.each(['p="old"', "p={'old'}", "text", "{42}"])(
    "round-trips edits to %s",
    (position) => {
      const prop = position.startsWith("p=")
      const source =
        'export const View = () => <div left="same" ' +
        (prop ? position + ">" : ">" + position) +
        '<br right="same" /></div>'
      const original = jsxLiterals(source, tsx)[1]!
      for (const value of values) {
        const result = replaceLiteral(original, value)
        const current = jsxLiterals(result, tsx)[1]!
        expect(current).toMatchObject({
          element: {
            name: original.element.name,
            line: original.element.line,
            column: original.element.column,
          },
          kind: original.kind,
          value,
        })
        expect(current.key).toBe(original.key)
        expect(result.slice(0, current.start)).toBe(
          source.slice(0, original.start)
        )
        expect(result.slice(current.end)).toBe(source.slice(original.end))
        const tree = compile(result, { jsx: true }).call("View") as {
          props: { p: unknown }
          children: unknown[]
        }
        expect(prop ? tree.props.p : tree.children[0]).toBe(value)
      }
    }
  )

  it("keeps cooked-away indentation for both plain and braced edits", () => {
    const raw = "\r\n  Old\r\n    title\r\n  "
    const source = "export const View = () => <p>" + raw + "</p>"
    const [literal] = jsxLiterals(source, tsx)
    expect(literal!.value).toBe("Old title")
    for (const [value, written] of [
      ["New", "New"],
      ["<", '{"<"}'],
    ] as const) {
      const result = replaceLiteral(literal!, value)
      expect(result).toBe(source.replace("Old\r\n    title", written))
      expect(jsxLiterals(result, tsx).map((l) => l.value)).toEqual([value])
    }
  })

  it("accepts only a literal jsxLiterals returned, and primitive values", () => {
    const source = 'export const View = () => <h1 title="old">Text</h1>'
    const literal = jsxLiterals(source, tsx)[0]!
    const invalid = expect.objectContaining({ code: "INVALID_INPUT" })
    let read = false
    const getter = {
      get start() {
        read = true
        return literal.start
      },
    }
    for (const copy of [{ ...literal }, getter, null]) {
      expect(() => replaceLiteral(copy as typeof literal, "ok")).toThrow(
        invalid
      )
    }
    expect(read).toBe(false)
    for (const value of [undefined, {}, NaN, Infinity, -Infinity]) {
      expect(() => replaceLiteral(literal, value as string)).toThrow(invalid)
    }
  })
})
