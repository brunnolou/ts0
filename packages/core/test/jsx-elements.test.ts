import { describe, expect, it } from "vitest"
import { compile } from "../src/index.js"
import {
  jsxElements,
  jsxLiterals,
  removeElement,
  renameElement,
  replaceElement,
  replaceLiteral,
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

describe("structural JSX edits", () => {
  it("renames paired and self-closing tags without touching props, nested tags or text", () => {
    const source = prefix + '< UI . Box tag="UI.Box"><UI.Box/>🪴</ UI. Box >'
    const [outer, inner] = jsxElements(source, tsx)
    const updated = renameElement(outer!, "h2")
    expect(updated).toBe(prefix + '< h2 tag="UI.Box"><UI.Box/>🪴</ h2 >')
    expect(renameElement(inner!, "UI.Heading")).toBe(
      source.replace("<UI.Box/>", "<UI.Heading/>")
    )
    const renamed = renameElement(
      jsxLiterals(prefix + "<p>text</p>", tsx)[0]!.element,
      "h2"
    )
    expect(compile(renamed, tsx).call("View")).toEqual({
      type: "h2",
      props: {},
      children: ["text"],
    })
  })

  it("rejects malformed, reserved and injected tag names", () => {
    const element = first(prefix + "<p>Text</p>")
    for (const name of ["", "h2 a", "h2/>", "A..B", "x\u202e", false, {}]) {
      expect(() => renameElement(element, name as string)).toThrow(invalid)
    }
    for (const name of ["x.Member", "UI.bad-name", "UI.__proto__"]) {
      expect(() => renameElement(element, name)).toThrow()
    }
  })

  it("replaces a complete subtree in its original expression or JSX context", () => {
    const subtree = "<section><h2>{1}</h2><p/></section>"
    for (const expr of [
      "<div><b/></div>",
      "true ? <b/> : null",
      "<div icon=<b/>/>",
      "[<b/>]",
    ]) {
      const source = prefix + expr
      const handle = jsxElements(source, tsx).find((e) => e.name === "b")!
      const result = replaceElement(handle, subtree)
      expect(result).toBe(source.replace("<b/>", subtree))
      expect(() => compile(result, tsx).call("View")).not.toThrow()
    }
    const root = first(prefix + subtree)
    expect(replaceElement(root, "<b/>")).toBe(prefix + "<b/>")
  })

  it("accepts only a single named element occupying the entire replacement", () => {
    const child = jsxElements(prefix + "<div><b/><i/></div>", tsx)[1]!
    for (const value of [
      "",
      "<i/><u/>",
      "<><i/></>",
      "<i/>text",
      " <i/>",
      "<i/> ",
      "{<i/>}",
    ]) {
      expect(() => replaceElement(child, value)).toThrow(invalid)
    }
    expect(() => replaceElement(child, "<i></b>")).toThrow()
    expect(() => replaceElement(child, "<i>{/*\u2066*/}</i>")).toThrow(
      expect.objectContaining({ code: "TROJAN_SOURCE" })
    )
    const root = first(prefix + "<b/>")
    expect(() => replaceElement(root, "<i/>; export const other = 1")).toThrow(
      invalid
    )
    expect(() => replaceElement(root, "<i/> || <u/>")).toThrow(invalid)
  })

  it("removes complete direct children in elements and fragments while preserving surrounding source", () => {
    for (const expr of [
      "<div><b/>tail</div>",
      "<>head<b/></>",
      "<>\r\n  <b/>\r\n</>",
      "true ? <><b/></> : null",
      "<p>{1}<b/>{2}</p>",
      "<p><i/><b/><i/></p>",
    ]) {
      const source = prefix + expr
      const element = jsxElements(source, tsx).find((e) => e.name === "b")!
      expect(removeElement(element)).toBe(source.replace("<b/>", ""))
    }
  })

  it("rejects removal at expression positions even when the remaining source could parse", () => {
    for (const expr of [
      "<b/>",
      "[<b/>]",
      "<p>{<b/>}</p>",
      "<p icon=<b/>/>",
      "f(<b/>)",
      "true ? <b/> : null",
    ]) {
      const element = jsxElements(prefix + expr, tsx).find(
        (e) => e.name === "b"
      )!
      expect(() => removeElement(element)).toThrow(invalid)
    }
  })

  it("rejects removal that joins, re-cooks or drops a neighboring JSX text child", () => {
    for (const children of [
      "left<b/>right",
      "  <b/>\n",
      "left <b/>\n",
      "&am<b/>p;",
    ]) {
      const element = first(prefix + "<>" + children + "</>")
      expect(() => removeElement(element)).toThrow(invalid)
    }
  })

  it("requires original frozen handles before reading fields and enforces their snapshot length limit", () => {
    const source = prefix + "<p><b/>x</p>"
    const options = { ...tsx, limits: { maxSourceLength: source.length } }
    const handle = jsxElements(source, options)[1]!
    for (const fake of [
      null,
      { ...handle },
      JSON.parse(JSON.stringify(handle)),
      {
        get start() {
          throw new Error("read getter")
        },
      },
    ]) {
      expect(() => renameElement(fake as JsxElement, "h2")).toThrow(invalid)
      expect(() => replaceElement(fake as JsxElement, "<i/>")).toThrow(invalid)
      expect(() => removeElement(fake as JsxElement)).toThrow(invalid)
    }
    const limit = expect.objectContaining({ code: "SOURCE_LIMIT" })
    expect(() => renameElement(handle, "h2")).toThrow(limit)
    expect(() => replaceElement(handle, "<h2/>")).toThrow(limit)
    expect(() =>
      replaceLiteral(jsxLiterals(source, options)[0]!, "long")
    ).toThrow(limit)
    expect(() =>
      replaceElement(handle, {
        toString() {
          throw new Error("coerced")
        },
      } as never)
    ).toThrow(invalid)
    expect(removeElement(handle)).toBe(prefix + "<p>x</p>")
    expect(replaceElement(handle, "<i/>")).toBe(prefix + "<p><i/>x</p>")
  })
})
