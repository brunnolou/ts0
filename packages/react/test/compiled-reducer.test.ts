import { compile } from "@ts0/core"
import { expect, expectTypeOf, it, vi } from "vitest"
import {
  compileTsxView,
  defineCatalog,
  resolveDashboardSlots,
  streamTsxSections,
} from "../src/index.js"

const catalog = defineCatalog({
  components: { Text: { children: true } },
})
const pair = `
  export const initialState = data => data ?? 0
  export const reducer = (state, action) => state + action.value
`

it.each([
  ["export const initialState = () => 0", "reducer"],
  ["export const reducer = state => state", "initialState"],
])("names the missing partner for %s", (source, missing) => {
  expect(() =>
    compileTsxView(`${source}\nexport const View = () => null`, { catalog })
  ).toThrow(
    expect.objectContaining({
      code: "MISSING_EXPORT",
      message: expect.stringContaining(missing),
    })
  )
})

it("keeps the original data argument and requires a separate state argument", () => {
  const view = compileTsxView(
    `${pair}
     export const View = (data, state) => String(data) + ":" + String(state)`,
    { catalog }
  )
  if (view.initialState === undefined) {
    expect.unreachable("Expected a stateful view")
  }
  expectTypeOf(view.reducer).toBeFunction()
  expect(view.initialState()).toBe(0)
  expect(view.initialState(false)).toBe(false)
  expect(view.reducer(2, { type: "add", value: 3 })).toBe(5)
  expect(view.render(undefined, false)).toBe("undefined:false")
  expect(view.render(null, 0)).toBe("null:0")
  expect(() => {
    // @ts-expect-error Stateful views require the second argument.
    view.render(null)
  }).toThrow(expect.objectContaining({ code: "INVALID_INPUT" }))
})

it("leaves the reducer methods absent on a stateless compilation", () => {
  const view = compileTsxView("export const View = data => String(data)", {
    catalog,
  })
  expect(Object.hasOwn(view, "initialState")).toBe(false)
  expect(Object.hasOwn(view, "reducer")).toBe(false)
  expect(Object.hasOwn(view, "restoreState")).toBe(false)
  if (view.reducer !== undefined) {
    expect.unreachable("Expected a stateless view")
  }
  expectTypeOf(view.initialState).toEqualTypeOf<undefined>()
  expect(view.render("data")).toBe("data")
})

it("binds saved state admission to the compiled limits", () => {
  const view = compileTsxView(`${pair}\nexport const View = () => null`, {
    catalog,
    limits: { maxMemory: 128 },
  })
  if (view.initialState === undefined) {
    expect.unreachable("Expected a stateful view")
  }
  const { restoreState } = { ...view }
  const shared = [-0]
  const saved = restoreState({ left: shared, right: shared })
  expect(saved).toEqual({ left: [0], right: [0] })
  expect(Object.isFrozen(saved)).toBe(true)
  if (saved === null || typeof saved !== "object" || !("left" in saved)) {
    expect.unreachable("Expected a restored record")
  }
  expect(saved.left).not.toBe(saved.right)
  expect(Object.isFrozen(saved.left)).toBe(true)
  expect(() => restoreState("x".repeat(129))).toThrow(
    expect.objectContaining({ code: "MEMORY_LIMIT" })
  )
  const getter = vi.fn(() => 1)
  expect(() =>
    restoreState(
      Object.defineProperty({}, "amount", { get: getter, enumerable: true })
    )
  ).toThrow(expect.objectContaining({ code: "UNSAFE_DATA" }))
  expect(getter).not.toHaveBeenCalled()
  expect(() => restoreState(JSON.parse('{"__proto__":{}}'))).toThrow(
    expect.objectContaining({ code: "RESERVED_KEY" })
  )
})

it("restores only the values read by the core boundary", () => {
  const view = compileTsxView(`${pair}\nexport const View = () => null`, {
    catalog,
    limits: { maxMemory: 128 },
  })
  if (view.initialState === undefined) {
    expect.unreachable("Expected a stateful view")
  }
  const read = vi.fn(() => "x".repeat(129))
  const descriptor = vi.fn(Reflect.getOwnPropertyDescriptor)
  const target = { amount: 7 }
  const changing = new Proxy(target, {
    getOwnPropertyDescriptor: descriptor,
    get: read,
  })
  expect(view.restoreState(changing)).toEqual({ amount: 7 })
  expect(descriptor.mock.calls.filter(([, key]) => key === "amount")).toEqual([
    [target, "amount"],
  ])
  expect(read).not.toHaveBeenCalled()
})

it("allows only referenced catalog imports across a stateful module", () => {
  const read = vi.fn(() => "host")
  const options = { catalog, extraImports: { host: { read } } }
  const imports = 'import { read as resource } from "host"\n'
  const accepted = compileTsxView(
    imports + pair + "\nexport const View = () => <Text>catalog</Text>",
    options
  )
  expect(accepted.imports).toEqual([{ module: catalog.module, name: "Text" }])
  for (const reference of [
    "export const View = () => resource()",
    "function helper() { return resource() }\nexport const View = () => null",
  ]) {
    expect(() => compileTsxView(imports + pair + reference, options)).toThrow(
      expect.objectContaining({ message: expect.stringMatching(/read.*host/) })
    )
  }
  expect(read).not.toHaveBeenCalled()
  const stateless = compileTsxView(
    imports + "export const View = () => resource()",
    options
  )
  if (stateless.initialState === undefined) {
    expect(stateless.render()).toBe("host")
  }
  expect(read).toHaveBeenCalledOnce()
})

it("canonicalizes initializer and reducer outputs within the core limits", () => {
  const view = compileTsxView(
    `function shared() {
        const array = [{ zero: -0 }]
        return { a: array, b: array, own: undefined }
      }
      export const initialState = () => shared()
      export const reducer = (state, action) =>
        action.type === "invalid" ? undefined : shared()
      export const View = (_, state) => String(state.a === state.b)`,
    { catalog }
  )
  if (view.initialState === undefined) {
    expect.unreachable("Expected a stateful view")
  }
  const initial = view.initialState()
  for (const value of [initial, view.reducer(initial, { type: "valid" })]) {
    const snapshot = value as { a: readonly { zero: number }[]; b: unknown }
    expect(snapshot).toEqual({ a: [{ zero: 0 }], b: [{ zero: 0 }] })
    expect(snapshot.a).not.toBe(snapshot.b)
    expect(Object.isFrozen(snapshot)).toBe(true)
    expect(Object.isFrozen(snapshot.a)).toBe(true)
    expect(Object.isFrozen(snapshot.a[0])).toBe(true)
    expect(view.render(undefined, value)).toBe("false")
  }
  const raw = compile(
    "export function shared() { const items = [1]; return { a: items, b: items } }"
  ).call("shared")
  expect(raw).toBeDefined()
  expect(view.render(undefined, raw!)).toBe("true")
  expect(() => view.reducer(initial, { type: "invalid" })).toThrow(
    expect.objectContaining({ code: "UNSAFE_DATA" })
  )
  const oversized = compileTsxView(
    `export const initialState = () => "x".repeat(100)
      export const reducer = state => state
      export const View = () => null`,
    { catalog, limits: { maxMemory: 64 } }
  )
  expect(() => oversized.initialState?.()).toThrow(
    expect.objectContaining({ code: "MEMORY_LIMIT" })
  )
})

it("rejects stateful sections before rendering in both streaming and resolving", async () => {
  const source = `${pair}\nexport const View = () => "unexpected"`
  const error = { code: "STATEFUL_SECTION", category: "stream" }
  const events = []
  for await (const event of streamTsxSections(
    ["```tsx widget\n" + source + "\n```\n"],
    { catalog, slots: ["widget"] }
  )) {
    events.push(event)
  }
  expect(events).toMatchObject([
    { type: "layout" },
    { type: "section-error", id: "widget", error },
  ])
  const resolved = await resolveDashboardSlots({
    catalog,
    slots: ["widget"],
    maxAttempts: 1,
    generate: () => source,
  })
  expect(resolved.resolved.size).toBe(0)
  expect(resolved.errors.get("widget")).toMatchObject(error)
})
