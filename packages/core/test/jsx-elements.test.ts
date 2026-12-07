import { describe, expect, it } from "vitest"
import { compile } from "../src/index.js"
import {
  jsxElements,
  jsxLiterals,
  setLiteralProp,
  type JsxElement,
} from "../src/source.js"

const tsx = { jsx: true }
const invalid = expect.objectContaining({ code: "INVALID_INPUT" })
const prefix = "export const View = () => "
const first = (source: string) => jsxElements(source, tsx)[0]!

describe("jsxElements", () => {
  it("reports half-open UTF-16 ranges for nested, member and attribute elements", () => {
    const source = [
      "// 🪴",
      prefix + '<><UI.Box label="🪴" icon=<Icon/> >',
      "  {true ? <p>🪴</p> : null}",
      "</UI.Box></>",
    ].join("\r\n")
    const all = jsxElements(source, tsx)
    expect(all.map((e) => e.name)).toEqual(["UI.Box", "Icon", "p"])
    const [box, icon, p] = all
    expect(all.map((e) => source.slice(e.start, e.end))).toEqual([
      source.slice(source.indexOf("<UI.Box"), source.indexOf("</>")),
      "<Icon/>",
      "<p>🪴</p>",
    ])
    expect(box).toMatchObject({
      line: 2,
      column: prefix.length + 3,
      endLine: 4,
      endColumn: 10,
    })
    const column = source.split("\r\n")[1]!.indexOf("<Icon") + 1
    expect(icon).toMatchObject({
      line: 2,
      column,
      endLine: 2,
      endColumn: column + 7,
    })
    expect(p).toMatchObject({ line: 3, column: 11, endLine: 3, endColumn: 20 })
    expect([all, ...all].every(Object.isFrozen)).toBe(true)
  })

  it("counts CR, LF and Unicode separators, and parses the whole source", () => {
    const source = "// x\u2028// y\r" + prefix + "<p>\n\u2029</p>"
    expect(first(source)).toMatchObject({
      line: 3,
      column: prefix.length + 1,
      endLine: 5,
      endColumn: 5,
    })
    expect(() => first(source + "<")).toThrow()
    expect(() => first(source + "//\u2066")).toThrow(
      expect.objectContaining({ code: "TROJAN_SOURCE" })
    )
  })
})

describe("setLiteralProp", () => {
  it("round-trips inserted, replaced and removed primitives without executing guest code", () => {
    const source = prefix + '<div a="keep">Hi</div>'
    const original = first(source)
    const inserted = setLiteralProp(original, "data-$1", true)
    expect(inserted).toBe(prefix + '<div a="keep" data-$1={true}>Hi</div>')
    for (const value of [
      "",
      '"',
      "'",
      "\\",
      'x"/> <other/>',
      "{expr}",
      "a&b",
      "🪴",
      "a\r\nb",
      "\u061c\u200e\u200f\u202e\u2069\u2028\u2029",
      null,
      false,
      1e21,
      -0,
    ]) {
      const updated = setLiteralProp(first(inserted), "data-$1", value)
      expect(updated).not.toMatch(
        /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\u2028\u2029]/
      )
      const tree = compile(updated, tsx).call("View") as {
        props: Record<string, unknown>
      }
      expect(tree.props["data-$1"]).toBe(value)
      expect(setLiteralProp(first(updated), "data-$1", undefined)).toBe(source)
    }
    expect(setLiteralProp(original, "absent", undefined)).toBe(source)
    expect(setLiteralProp(original, "later", 3)).not.toContain("data-$1")
  })

  it("accepts a literal's element and preserves formatting outside the edited prop", () => {
    const source =
      prefix + '<Widget\r\n  enabled\r\n  title = "ok" {/*keep*/}\r\n/>'
    const handle = jsxLiterals(source, tsx)[0]!.element
    expect(setLiteralProp(handle, "enabled", false)).toBe(
      source.replace("enabled", "enabled={false}")
    )
    expect(setLiteralProp(handle, "title", null)).toBe(
      source.replace('"ok"', "{null}")
    )
    expect(setLiteralProp(handle, "title", undefined)).toBe(
      source.replace('\r\n  title = "ok"', "")
    )
    expect(setLiteralProp(handle, "new-prop", "v")).toBe(
      source.replace('"ok"', '"ok" new-prop="v"')
    )
    expect(
      setLiteralProp(first(prefix + '<Box a="x"b/>'), "a", undefined)
    ).toBe(prefix + "<Box b/>")
    expect(setLiteralProp(first(prefix + "<Box/>"), "toString", true)).toBe(
      prefix + "<Box toString={true}/>"
    )
  })

  it("refuses ambiguous elements, dynamic targets, reserved names and invalid keys", () => {
    for (const tag of [
      "<X {...p}/>",
      "<X x={p.x}/>",
      "<X x=<Y/>/>",
      "<X x={(1)}/>",
      "<X a a/>",
    ]) {
      const element = first(prefix + tag)
      for (const value of [true, undefined]) {
        expect(() => setLiteralProp(element, "x", value)).toThrow(invalid)
      }
    }
    const element = first(prefix + "<X x={p.x}/>")
    expect(setLiteralProp(element, "a", 1)).toBe(prefix + "<X x={p.x} a={1}/>")
    for (const key of [
      "",
      "children",
      "__proto__",
      "2nd",
      "é",
      "x y",
      "x=y",
      "x\n",
      "x.y",
      "x\u202e",
      'x="y"/> <Y',
      null,
      {},
    ]) {
      expect(() => setLiteralProp(element, key as string, true)).toThrow(
        invalid
      )
    }
  })

  it("rejects forged handles, unsupported values, and edits outside the snapshot limit", () => {
    const source = prefix + "<X/>"
    const handle = jsxElements(source, {
      jsx: true,
      limits: { maxSourceLength: source.length },
    })[0]!
    for (const fake of [
      null,
      0,
      { ...handle },
      JSON.parse(JSON.stringify(handle)),
      {
        get start() {
          throw new Error("read getter")
        },
      },
    ]) {
      expect(() => setLiteralProp(fake as JsxElement, "x", 1)).toThrow(invalid)
    }
    for (const value of [{}, NaN, -Infinity, 1n]) {
      expect(() => setLiteralProp(handle, "x", value as number)).toThrow(
        invalid
      )
    }
    expect(() => setLiteralProp(handle, "x", "ok")).toThrow(
      expect.objectContaining({ code: "SOURCE_LIMIT" })
    )
  })
})
