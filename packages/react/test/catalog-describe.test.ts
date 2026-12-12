import { expect, it, vi } from "vitest"
import {
  actionFor,
  compileTsxView,
  defineCatalog,
  prop,
  type PropSchema,
  type ValidatedElementNode,
} from "../src/index.js"

it("describes snapshotted rules as cached deeply frozen data without executing validators", () => {
  const custom = vi.fn((value: unknown) => value)
  const allowed = ["save"]
  const values = ["a", "b"]
  const fields = { files: prop.optional(prop.array(prop.enum(values))) }
  const config = {
    components: {
      Button: {
        props: {
          onChange: prop.action(prop.object({ enabled: prop.boolean() })),
          onPress: prop.optional(prop.action()),
          onCommand: prop.optional(prop.command(allowed)),
          opaque: prop.optional(custom),
        },
        children: { allowed: ["Button"], max: 2 },
      },
      Any: { props: { run: prop.command() } },
      Internal: { unlisted: true, props: { run: prop.command() } },
    },
    commands: {
      save: { description: "Save the host document.", payload: fields },
      empty: { payload: {} },
      reset: {},
    },
  }
  const catalog = defineCatalog(config)
  allowed.push("reset")
  values.push("c")
  config.commands.save.description = "changed"
  config.components.Internal.unlisted = false
  const description = catalog.describe()
  expect(catalog.describe()).toBe(description)
  expect(custom).not.toHaveBeenCalled()
  expect(description.components.Internal).toBeUndefined()
  expect(catalog.componentOf("Internal")).toBeDefined()
  expect(description.components.Button.props.onChange).toEqual({
    kind: "action",
    optional: false,
    nullable: false,
    value: {
      kind: "object",
      optional: false,
      nullable: false,
      fields: {
        enabled: { kind: "boolean", optional: false, nullable: false },
      },
    },
  })
  expect(description.components.Button.props.onCommand).toMatchObject({
    commands: ["save"],
  })
  expect(description.components.Button.props.opaque.kind).toBe("custom")
  expect(description.commands.save).toEqual({
    description: "Save the host document.",
    props: ["Button.onCommand", "Any.run"],
    payload: {
      files: {
        kind: "array",
        optional: true,
        nullable: false,
        item: {
          kind: "enum",
          optional: false,
          nullable: false,
          values: ["a", "b"],
        },
      },
    },
  })
  expect(description.commands.empty.payload).toEqual({})
  expect(description.commands.reset).not.toHaveProperty("payload")
  function inspect(value: unknown): void {
    expect(typeof value).not.toBe("function")
    if (value !== null && typeof value === "object") {
      expect(Object.isFrozen(value)).toBe(true)
      expect(
        Array.isArray(value) ||
          [null, Object.prototype].includes(Object.getPrototypeOf(value))
      ).toBe(true)
      for (const child of Object.values(value)) {
        inspect(child)
      }
    }
  }
  inspect(description)
  expect(JSON.parse(JSON.stringify(description))).toEqual(description)
  expect(() =>
    Object.assign(description.commands.save, { description: "forged" })
  ).toThrow()
  const lookup = catalog.componentOf("Button")!
  ;(lookup.children.allowed as string[]).push("Internal")
  expect(description.components.Button.children.allowed).toEqual(["Button"])
})

it("preserves component, binding, payload and event enforcement before and after inspection", () => {
  const catalog = defineCatalog({
    components: {
      Button: {
        props: {
          change: prop.action(prop.boolean()),
          run: prop.optional(prop.command(["save"])),
        },
      },
      Internal: { unlisted: true },
    },
    commands: { save: { payload: { id: prop.number() } }, reset: {} },
  })
  const raw = (props: object, type = "Button") => ({
    type,
    props,
    children: [],
  })
  function verify() {
    const node = catalog.validateTree(
      raw({
        change: { type: "localName", payload: "guest" },
        run: { type: "save", payload: { id: 1 } },
      })
    ) as ValidatedElementNode
    expect(actionFor(node, "change", true)).toEqual({
      type: "localName",
      payload: "guest",
      value: true,
    })
    expect(() => actionFor(node, "change", "true")).toThrow()
    expect(() =>
      catalog.validateTree(
        raw({ change: { type: "otherName" }, run: { type: "reset" } })
      )
    ).toThrow()
    expect(() =>
      catalog.validateTree(
        raw({
          change: { type: "localName" },
          run: { type: "save", payload: { id: "1" } },
        })
      )
    ).toThrow()
    expect(() => catalog.validateTree(raw({}, "Unknown"))).toThrow()
    expect(() => catalog.validateTree(raw({}, "Internal"))).not.toThrow()
    expect(() => actionFor({ ...node }, "change", true)).toThrow()
  }
  verify()
  catalog.describe()
  verify()
  expect(catalog.describe().components.Button.props.change).not.toHaveProperty(
    "type"
  )
})

it("rejects unknown command allowlists, including nested schemas", () => {
  for (const schema of [
    prop.command(["missing"]),
    prop.optional(prop.command(["missing"])),
    prop.object({ nested: prop.array(prop.command(["missing"])) }),
    prop.action(prop.command(["missing"])),
  ]) {
    expect(() =>
      defineCatalog({ components: { Button: { props: { run: schema } } } })
    ).toThrow(expect.objectContaining({ code: "INVALID_CATALOG_INPUT" }))
  }
  expect(() =>
    defineCatalog({
      components: {},
      commands: { save: { payload: { nested: prop.command(["missing"]) } } },
    })
  ).toThrow()
})

it("does not run custom action or payload parsers while describing", () => {
  const parse = vi.fn(() => {
    throw new Error("must not run")
  })
  const catalog = defineCatalog({
    components: {
      Button: {
        props: { action: prop.action({ parse }), run: prop.command() },
      },
    },
    commands: { save: { payload: { opaque: parse } } },
  })
  expect(catalog.describe().components.Button.props.action).toMatchObject({
    value: { kind: "custom" },
  })
  expect(catalog.describe().commands.save.payload?.opaque.kind).toBe("custom")
  expect(parse).not.toHaveBeenCalled()
})

it("keeps no-payload and empty-payload enforcement distinct after description", () => {
  const catalog = defineCatalog({
    components: { Button: { props: { run: prop.command() } } },
    commands: { reset: {}, empty: { payload: {} } },
  })
  const raw = (run: object) => ({
    type: "Button",
    props: { run },
    children: [],
  })
  for (const inspect of [false, true]) {
    if (inspect) {
      catalog.describe()
    }
    expect(() => catalog.validateTree(raw({ type: "reset" }))).not.toThrow()
    expect(() =>
      catalog.validateTree(raw({ type: "reset", payload: {} }))
    ).toThrow()
    expect(() =>
      catalog.validateTree(raw({ type: "empty", payload: {} }))
    ).not.toThrow()
    expect(() =>
      catalog.validateTree(raw({ type: "empty", payload: { extra: true } }))
    ).toThrow()
    expect(() => catalog.validateTree(raw({ type: "unregistered" }))).toThrow()
  }
})

it("validates documentation metadata without invoking accessors", () => {
  const get = vi.fn(() => "secret")
  expect(() =>
    defineCatalog({
      components: { Button: { unlisted: "yes" as unknown as boolean } },
    })
  ).toThrow()
  expect(() =>
    defineCatalog({
      components: {},
      commands: { save: { description: 1 as unknown as string } },
    })
  ).toThrow()
  expect(() =>
    defineCatalog({
      components: {},
      commands: {
        save: Object.defineProperty({}, "description", {
          enumerable: true,
          get,
        }),
      },
    })
  ).toThrow()
  expect(get).not.toHaveBeenCalled()
})

it("exposes no guest import or admission authority through a description", () => {
  const catalog = defineCatalog({ components: { Button: {} } })
  const description = catalog.describe()
  expect(catalog.imports).not.toHaveProperty("describe")
  expect(() =>
    compileTsxView(
      'import { describe } from "@ui"; export function View() { return describe(); }',
      { catalog }
    )
  ).toThrow()
  expect(() => catalog.validateTree(description)).toThrow()
  expect(() =>
    actionFor(description as unknown as ValidatedElementNode, "run")
  ).toThrow()
})

it("reuses descriptions for shared schema graphs within each catalog", () => {
  const leaf = prop.command()
  let schema: PropSchema = leaf
  // Only 41 schemas, but expanding references would visit over a trillion paths.
  for (let depth = 0; depth < 40; depth += 1) {
    schema = prop.object({ left: schema, right: schema })
  }
  const make = (name: string) =>
    defineCatalog({
      components: { Button: { props: { first: schema, second: schema } } },
      commands: { [name]: { payload: { shared: schema } } },
    })
  const catalog = make("save")
  const description = catalog.describe()
  let info = description.components.Button.props.first
  expect(info).toBe(description.components.Button.props.second)
  expect(info).toBe(description.commands.save.payload?.shared)
  expect(info).toBe(catalog.propsOf("Button")?.first)
  for (let depth = 0; depth < 40; depth += 1) {
    if (info.kind !== "object") {
      throw new Error("Expected object schema")
    }
    expect(info.fields.left).toBe(info.fields.right)
    expect(Object.isFrozen(info)).toBe(true)
    info = info.fields.left
  }
  expect(info).toMatchObject({ kind: "command", commands: ["save"] })
  let other = make("reset").describe().components.Button.props.first
  for (let depth = 0; depth < 40; depth += 1) {
    if (other.kind !== "object") {
      throw new Error("Expected object schema")
    }
    other = other.fields.left
  }
  expect(other).toMatchObject({ kind: "command", commands: ["reset"] })
  expect(other).not.toBe(info)
})

it("rejects malformed schema metadata without exposing live values", () => {
  const live = { secret: "host value" }
  for (const value of [live, () => "host", 1, null]) {
    expect(() => prop.enum([value] as unknown as string[])).toThrow(
      expect.objectContaining({ code: "INVALID_CATALOG_INPUT" })
    )
    expect(() => prop.command([value] as unknown as string[])).toThrow(
      expect.objectContaining({ code: "INVALID_CATALOG_INPUT" })
    )
  }
  expect(Object.isFrozen(live)).toBe(false)
})

it("checks a shared allowlist independently for each catalog", () => {
  const run = prop.command(["save"])
  const components = { Button: { props: { run } } }
  const first = defineCatalog({ components, commands: { save: {} } })
  first.describe()
  expect(() => defineCatalog({ components, commands: { reset: {} } })).toThrow(
    expect.objectContaining({ code: "INVALID_CATALOG_INPUT" })
  )
})
