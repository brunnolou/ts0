import { describe, expect, it, vi } from "vitest"
import { defineCatalog, prop, type PropInfo } from "../src/index.js"

describe("catalog.propsOf", () => {
  it("describes all built-in prop kinds and custom validators", () => {
    const parse = vi.fn((value: unknown) => value)
    const catalog = defineCatalog({
      components: {
        Card: {
          props: {
            title: prop.string(),
            count: prop.number(),
            visible: prop.boolean(),
            mode: prop.enum(["compact", "full"]),
            url: prop.safeUrl(),
            items: prop.array(prop.optional(prop.string())),
            settings: prop.object({ count: prop.nullable(prop.number()) }),
            onChange: prop.action(prop.string()),
            onSave: prop.command(["save"]),
            customFunction: parse,
            customParser: { parse },
          },
        },
        Empty: {},
      },
      commands: { save: {} },
    })
    const flags = { optional: false, nullable: false }
    expect(catalog.propsOf("Card")).toEqual({
      title: { ...flags, kind: "string" },
      count: { ...flags, kind: "number" },
      visible: { ...flags, kind: "boolean" },
      mode: { ...flags, kind: "enum", values: ["compact", "full"] },
      url: { ...flags, kind: "safeUrl" },
      items: {
        ...flags,
        kind: "array",
        item: { ...flags, kind: "string", optional: true },
      },
      settings: {
        ...flags,
        kind: "object",
        fields: { count: { ...flags, kind: "number", nullable: true } },
      },
      onChange: {
        ...flags,
        kind: "action",
        value: { ...flags, kind: "string" },
      },
      onSave: { ...flags, kind: "command", commands: ["save"] },
      customFunction: { ...flags, kind: "custom" },
      customParser: { ...flags, kind: "custom" },
    } satisfies Record<string, PropInfo>)
    expect(parse).not.toHaveBeenCalled()
    expect(catalog.propsOf("Empty")).toEqual({})
    expect(catalog.propsOf("Unknown")).toBeUndefined()
    expect(catalog.propsOf("constructor")).toBeUndefined()
  })

  it("unwraps nested schemas and reports whether the prop can be omitted", () => {
    const catalog = defineCatalog({
      components: {
        Card: {
          props: {
            mode: prop.optional(prop.enum(["compact", "full"])),
            title: prop.optional(prop.nullable(prop.optional(prop.string()))),
            note: prop.nullable(prop.optional((value) => value)),
          },
        },
      },
    })
    expect(catalog.propsOf("Card")).toEqual({
      mode: {
        kind: "enum",
        values: ["compact", "full"],
        optional: true,
        nullable: false,
      },
      title: { kind: "string", optional: true, nullable: true },
      note: { kind: "custom", optional: false, nullable: true },
    })
    expect(() =>
      catalog.validateTree({ type: "Card", props: {}, children: [] })
    ).toThrow(/missing required prop "note"/)
    expect(
      catalog.validateTree({
        type: "Card",
        props: { note: null },
        children: [],
      })
    ).toMatchObject({
      props: { note: null },
    })
  })

  it("caches frozen snapshots of the declared props and enum values", () => {
    const values = ["compact", "full"]
    const props = { mode: prop.enum(values) }
    const catalog = defineCatalog({ components: { Card: { props } } })
    values.push("extra")
    props.mode = prop.enum(["other"])

    const info = catalog.propsOf("Card")!
    const mode = info.mode
    expect(catalog.propsOf("Card")).toBe(info)
    expect(Object.getPrototypeOf(info)).toBeNull()
    expect(Object.getPrototypeOf(mode)).toBeNull()
    expect(info.toString).toBeUndefined()
    expect(Reflect.deleteProperty(info, "mode")).toBe(false)
    expect(Reflect.set(mode, "optional", true)).toBe(false)
    expect(mode.kind).toBe("enum")
    if (mode.kind === "enum") {
      expect(Object.isFrozen(mode.values)).toBe(true)
      expect(Reflect.set(mode.values, 0, "other")).toBe(false)
      expect(mode.values).toEqual(["compact", "full"])
    }
    expect(() =>
      catalog.validateTree({
        type: "Card",
        props: { mode: "extra" },
        children: [],
      })
    ).toThrow(
      '<Card>: invalid value for prop "mode": Expected one of "compact", "full".'
    )
  })

  it("says how to write a prop the catalog would admit", () => {
    const catalog = defineCatalog({
      components: {
        svg: {
          props: {
            "aria-hidden": prop.optional(prop.boolean()),
            viewBox: prop.optional(prop.string()),
          },
        },
        rect: {
          props: {
            x: prop.optional(prop.number()),
            strokeWidth: prop.optional(prop.number()),
            xlinkHref: prop.optional(prop.string()),
          },
        },
        div: { props: { id: prop.optional(prop.string()) } },
        Shape: {
          props: {
            xmlNs: prop.optional(prop.string()),
            settings: prop.optional(prop.object({ xmlNs: prop.string() })),
          },
        },
      },
    })
    const check = (type: string, props: Record<string, unknown>) => () =>
      catalog.validateTree({ type, props, children: [] })
    expect(check("svg", { "aria-hidden": "yes" })).toThrow(
      '<svg>: invalid value for prop "aria-hidden": Expected a boolean. Write {true}, not "true".'
    )
    expect(check("svg", { "aria-hidden": 1 })).toThrow(/Expected a boolean\.$/)
    // A hint never repeats the value, which may be host data.
    expect(check("rect", { x: "4512" })).toThrow(
      '<rect>: invalid value for prop "x": Expected a finite number. Write {10}, not "10".'
    )
    expect(check("rect", { x: true })).toThrow(/Expected a finite number\.$/)
    expect(check("svg", { xmlns: "http://www.w3.org/2000/svg" })).toThrow(
      '<svg>: unknown prop "xmlns". Omit it: the tag\'s namespace is implicit. Allowed props: aria-hidden, viewBox.'
    )
    expect(check("svg", { "xmlns:xlink": "" })).toThrow(/Omit it/)
    expect(check("svg", { viewbox: "0 0 1 1" })).toThrow(
      '<svg>: unknown prop "viewbox". Write "viewBox". Allowed props: aria-hidden, viewBox.'
    )
    expect(check("rect", { "stroke-width": 2 })).toThrow(
      /Write "strokeWidth"\./
    )
    expect(check("rect", { "xlink:href": "/a" })).toThrow(/Write "xlinkHref"\./)
    expect(check("rect", { fill: "red" })).toThrow(
      '<rect>: unknown prop "fill". Allowed props: x, strokeWidth, xlinkHref.'
    )
    // A tag refuses id after validation, so it is never suggested or listed.
    expect(check("div", { ID: "a" })).toThrow(
      '<div>: unknown prop "ID". Allowed props: none.'
    )
    // Outside a tag, the admitted spelling wins and xmlns is a plain name.
    expect(check("Shape", { XMLNS: "a" })).toThrow(/Write "xmlNs"\./)
    expect(check("Shape", { settings: { XMLNS: "a" } })).toThrow(
      'unknown prop "XMLNS". Write "xmlNs". Allowed props: xmlNs.'
    )
    expect(check("Shape", { xmlns: "a", xmlNs: "a" })).not.toThrow(/Omit/)
  })

  it("gives the host's fixed message when a custom schema rejects", () => {
    const color = prop.custom((value: unknown) => {
      if (value !== "red") {
        throw new Error(`Host detail for ${String(value)}`)
      }
      return value
    }, "Expected a colour such as red.")
    const catalog = defineCatalog({
      components: {
        rect: {
          props: {
            fill: prop.optional(color),
            x: prop.optional(prop.custom(prop.number(), "Expected a number.")),
          },
        },
      },
    })
    const check = (props: Record<string, unknown>) => () =>
      catalog.validateTree({ type: "rect", props, children: [] })
    expect(check({ fill: "blue" })).toThrow(
      '<rect>: invalid value for prop "fill": Expected a colour such as red.'
    )
    expect(check({ x: "4" })).toThrow(
      '<rect>: invalid value for prop "x": Expected a number.'
    )
    expect(check({ fill: "red", x: 4 })).not.toThrow()
    expect(catalog.propsOf("rect")).toEqual({
      fill: { kind: "custom", optional: true, nullable: false },
      x: { kind: "number", optional: true, nullable: false },
    })
    const mode = prop.custom(
      prop.nullable(prop.enum(["a", "b"])),
      "Expected a or b."
    )
    expect(
      defineCatalog({ components: { Card: { props: { mode } } } }).propsOf(
        "Card"
      )?.mode
    ).toEqual({
      kind: "enum",
      values: ["a", "b"],
      optional: false,
      nullable: true,
    })
    expect(() => prop.nullable(prop.action())).toThrow(
      expect.objectContaining({ code: "INVALID_CATALOG_INPUT" })
    )
    expect(() => prop.nullable(prop.optional(prop.command()))).toThrow(
      expect.objectContaining({ code: "INVALID_CATALOG_INPUT" })
    )
    expect(() => prop.custom((value: unknown) => value, "")).toThrow(
      "A custom prop message must have 1 to 200 characters."
    )
    for (const inner of [
      prop.optional(prop.number()),
      prop.action(),
      prop.command(["save"]),
    ]) {
      expect(() => prop.custom(inner, "Expected a value.")).toThrow(
        "prop.custom cannot wrap an optional, action or command schema."
      )
    }
  })
})
