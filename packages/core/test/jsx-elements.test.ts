import { describe, expect, it, vi } from "vitest"
import * as parser from "../src/parse.js"
import { compile } from "../src/index.js"
import {
  jsxElements,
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

describe("inspection and edits", () => {
  it.each([
    ["<p><X/></p>", true],
    ["<X/>", false],
    ["<p>{xs.map(x => <X/>)}</p>", false],
    ["<p>{cond && <X/>}</p>", false],
    ["cond ? <X/> : null", false],
    ["<p icon=<X/>/>", false],
    ["<>left<X/>right</>", false],
    ["<>&<X/>amp;</>", false],
    ["<>ap;&amp;\n<X/>\t</>", false],
    ["<>left <X/>\n</>", false],
    ["<>\n<X/> right</>", false],
    ["<>left<X/>\n</>", true],
    ["<>\r\n  <X/>\r\n</>", true],
  ] as const)("preflights the named element in %s", (expr, removable) => {
    const source = prefix + expr
    const handle = jsxElements(source, tsx).find((e) => e.name === "X")!
    expect(handle.removeBlocked === undefined).toBe(removable)
    if (removable) {
      expect(removeElement(handle).source).toBe(source.replace("<X/>", ""))
    } else {
      expect(() => removeElement(handle)).toThrow(invalid)
    }
    expect(renameElement(handle, "UI.Card").source).toBe(
      source.replace("<X/>", "<UI.Card/>")
    )
    expect(replaceElement(handle, "<i>ok</i>").source).toBe(
      source.replace("<X/>", "<i>ok</i>")
    )
    expect(setLiteralProp(handle, "open", false).source).toBe(
      source.replace("<X/>", "<X open={false}/>")
    )
  })

  it("classifies written props and checks both editing an existing key and inserting a new key", () => {
    const source =
      prefix +
      '<X bare a={-1} title="t" expr={p.x} paren={(1)} icon=<I/> children="reserved" constructor/>'
    const handle = first(source)
    expect(Object.isFrozen(handle.attributes)).toBe(true)
    expect(handle.attributes.every(Object.isFrozen)).toBe(true)
    expect(handle.attributes).toEqual([
      { key: "bare", kind: "literal", value: true },
      { key: "a", kind: "literal", value: -1 },
      { key: "title", kind: "literal", value: "t" },
      { key: "expr", kind: "dynamic" },
      { key: "paren", kind: "dynamic" },
      { key: "icon", kind: "dynamic" },
      { key: "children", kind: "reserved" },
      { key: "constructor", kind: "literal", value: true },
    ])
    for (const key of [
      "bare",
      "a",
      "title",
      "constructor",
      "toString",
      "new-key",
    ]) {
      for (const value of [true, undefined]) {
        expect(() => setLiteralProp(handle, key, value)).not.toThrow()
      }
    }
    for (const key of [
      "expr",
      "paren",
      "icon",
      "children",
      "__proto__",
      "x.y",
    ]) {
      for (const value of [null, undefined]) {
        expect(() => setLiteralProp(handle, key, value)).toThrow(invalid)
      }
    }
  })

  it.each([
    ["<X a={null} {...props} other={p.x}/>", "spread"],
    ["<X a={null} a={p.x}/>", "duplicate"],
  ])("keeps written values and dynamic names on %s", (tag, reason) => {
    const handle = first(prefix + "<>" + tag + "</>")
    expect(handle.propEditsBlocked).toBe(reason)
    expect(handle.attributes).toEqual([
      { key: "a", kind: "literal", value: null },
      { key: reason === "spread" ? "other" : "a", kind: "dynamic" },
    ])
    for (const key of ["a", "absent"]) {
      for (const value of [true, undefined]) {
        expect(() => setLiteralProp(handle, key, value)).toThrow(invalid)
      }
    }
    expect(removeElement(handle).source).toBe(prefix + "<></>")
    expect(renameElement(handle, "p").source).toContain(tag.replace("<X", "<p"))
    expect(replaceElement(handle, "<i/>").source).toBe(prefix + "<><i/></>")
  })

  it("checks the concrete edit in context and under the original limits", () => {
    const handle = first(prefix + "[a as T<1, <b>x</b>, '>']")
    const snippet = "<b>it's</b>"
    expect(first(prefix + snippet).name).toBe("b")
    expect(() => replaceElement(handle, snippet)).toThrow(
      expect.objectContaining({ code: "SYNTAX_ERROR" })
    )

    const source = prefix + "<X/>"
    const limited = jsxElements(source, {
      ...tsx,
      limits: { maxSourceLength: source.length },
    })[0]!
    for (const name of ["UI.__proto__", "long"]) {
      expect(() => renameElement(limited, name)).toThrow()
    }
    expect(replaceElement(limited, "<p/>").source).toBe(prefix + "<p/>")
    expect(setLiteralProp(limited, "a", undefined).source).toBe(source)
  })
})

describe("setLiteralProp", () => {
  it("round-trips inserted, replaced and removed primitives without executing guest code", () => {
    const source = prefix + '<div a="keep">Hi</div>'
    const original = first(source)
    const inserted = setLiteralProp(original, "data-$1", true).source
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
      const updated = setLiteralProp(first(inserted), "data-$1", value).source
      expect(updated).not.toMatch(
        /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\u2028\u2029]/
      )
      const tree = compile(updated, tsx).call("View") as {
        props: Record<string, unknown>
      }
      expect(tree.props["data-$1"]).toBe(value)
      expect(setLiteralProp(first(updated), "data-$1", undefined).source).toBe(
        source
      )
    }
    expect(setLiteralProp(original, "absent", undefined).source).toBe(source)
    expect(setLiteralProp(original, "later", 3).source).not.toContain("data-$1")
  })

  it("preserves formatting outside the edited prop", () => {
    const source =
      prefix + '<Widget\r\n  enabled\r\n  title = "ok" {/*keep*/}\r\n/>'
    const handle = first(source)
    expect(setLiteralProp(handle, "enabled", false).source).toBe(
      source.replace("enabled", "enabled={false}")
    )
    expect(setLiteralProp(handle, "title", null).source).toBe(
      source.replace('"ok"', "{null}")
    )
    expect(setLiteralProp(handle, "title", undefined).source).toBe(
      source.replace('\r\n  title = "ok"', "")
    )
    expect(setLiteralProp(handle, "new-prop", "v").source).toBe(
      source.replace('"ok"', '"ok" new-prop="v"')
    )
    expect(
      setLiteralProp(first(prefix + '<Box a="x"b/>'), "a", undefined).source
    ).toBe(prefix + "<Box b/>")
    expect(
      setLiteralProp(first(prefix + "<Box/>"), "toString", true).source
    ).toBe(prefix + "<Box toString={true}/>")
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
    expect(setLiteralProp(element, "a", 1).source).toBe(
      prefix + "<X x={p.x} a={1}/>"
    )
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
    const updated = renameElement(outer!, "h2").source
    expect(updated).toBe(prefix + '< h2 tag="UI.Box"><UI.Box/>🪴</ h2 >')
    expect(renameElement(inner!, "UI.Heading").source).toBe(
      source.replace("<UI.Box/>", "<UI.Heading/>")
    )
    const renamed = renameElement(first(prefix + "<p>text</p>"), "h2").source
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
      const result = replaceElement(handle, subtree).source
      expect(result).toBe(source.replace("<b/>", subtree))
      expect(() => compile(result, tsx).call("View")).not.toThrow()
    }
    const root = first(prefix + subtree)
    expect(replaceElement(root, "<b/>").source).toBe(prefix + "<b/>")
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
      expect(removeElement(element).source).toBe(source.replace("<b/>", ""))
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
      replaceLiteral(
        jsxElements(source, options)[0]!.literalChildren[0]!,
        "long"
      )
    ).toThrow(limit)
    expect(() =>
      replaceElement(handle, {
        toString() {
          throw new Error("coerced")
        },
      } as never)
    ).toThrow(invalid)
    expect(removeElement(handle).source).toBe(prefix + "<p>x</p>")
    expect(replaceElement(handle, "<i/>").source).toBe(prefix + "<p><i/>x</p>")
  })
})

describe("edit result handles", () => {
  it("inspects once, reads structural hints without parsing, and validates a chosen edit once", () => {
    const parses = vi.spyOn(parser, "parse")
    try {
      const element = first(prefix + "<><p a={null}>hello</p></>")
      expect(parses).toHaveBeenCalledTimes(1)
      expect(element.attributes[0]).toMatchObject({
        kind: "literal",
        value: null,
      })
      expect(element.literalChildren[0]!.value).toBe("hello")
      expect(element.removeBlocked).toBeUndefined()
      expect(element.propEditsBlocked).toBeUndefined()
      expect(parses).toHaveBeenCalledTimes(1)
      const edit = renameElement(element, "h2")
      expect(edit.elementOf(element)).toBe(edit.elements[0])
      expect(parses).toHaveBeenCalledTimes(2)
    } finally {
      parses.mockRestore()
    }
  })

  it("maps a paired rename across Unicode and CRLF, including nested and later tags", () => {
    const source = prefix + "<><UI.Box>🪴\r\n<i/></UI.Box><b/></>"
    const [box, inner, tail] = jsxElements(source, tsx)
    const result = renameElement(box!, "section")
    expect(result.elements).toEqual(jsxElements(result.source, tsx))
    expect(result.elementOf(box!)).toBe(result.elements[0])
    expect(result.elementOf(inner!)).toBe(result.elements[1])
    expect(result.elementOf(tail!)).toBe(result.elements[2])
    expect(result.elementOf(tail!)).toMatchObject({ line: 2, column: 15 })
    expect(() => result.elementOf(first(source))).toThrow(invalid)
    expect(() => result.elementOf({ ...box! })).toThrow(invalid)
    expect(
      setLiteralProp(result.elementOf(inner!)!, "a", null).source
    ).toContain("<i a={null}/>")
  })

  it("maps surviving ancestors and siblings through subtree replacement and removal", () => {
    const source = prefix + "<main><i/><b><b/></b><i/></main>"
    const [root, left, selected, child, right] = jsxElements(source, tsx)
    for (const remove of [true, false]) {
      const edit = remove
        ? removeElement(selected!)
        : replaceElement(selected!, "<p><u/><u/></p>")
      expect(edit.elementOf(root!)).toBe(edit.elements[0])
      expect(edit.elementOf(left!)).toBe(edit.elements[1])
      expect(edit.elementOf(selected!)).toBe(
        remove ? undefined : edit.elements[2]
      )
      expect(edit.elementOf(child!)).toBeUndefined()
      expect(edit.elementOf(right!)).toBe(edit.elements.at(-1))
    }
  })
})
