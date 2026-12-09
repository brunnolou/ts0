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
    })
    const flags = { optional: false, nullable: false }
    expect(catalog.propsOf("Card")).toEqual({
      title: { ...flags, kind: "string" },
      count: { ...flags, kind: "number" },
      visible: { ...flags, kind: "boolean" },
      mode: { ...flags, kind: "enum", values: ["compact", "full"] },
      url: { ...flags, kind: "safeUrl" },
      items: { ...flags, kind: "array" },
      settings: { ...flags, kind: "object" },
      onChange: { ...flags, kind: "action" },
      onSave: { ...flags, kind: "command" },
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
})
