import type { Arg, Data } from "@ts0/core"
import { describe, expect, it, vi } from "vitest"
import {
  compileTsxView,
  defineCatalog,
  resolveDashboardSlots,
  streamTsxSections,
  type Action,
  type RenderErrorInfo,
} from "../src/index.js"

const catalog = defineCatalog({ components: { Text: { children: true } } })
const viewSource = "export const View = () => <Text>Stateless</Text>"
const stateSource = `
  export const initialState = () => 0
  export const reducer = (state) => state
  export const View = () => <Text>Stateful</Text>
`

function compileStateful(source: string, maxMemory?: number) {
  const view = compileTsxView(source, {
    catalog,
    limits: maxMemory === undefined ? undefined : { maxMemory },
  })
  expect(view).toMatchObject({
    initialState: expect.any(Function),
    reducer: expect.any(Function),
  })
  // The acceptance branch predates the compiled stateful view types.
  return view as typeof view & {
    initialState(data: Arg): Data
    reducer(state: Data, action: Action): Data
    render(data: Arg, state: Data): ReturnType<typeof view.render>
  }
}

function expectSectionDiagnostic(error: RenderErrorInfo) {
  const diagnostic = `${error.code} ${error.message}`
  expect(diagnostic).toMatch(/stateful|initialState|reducer/i)
  expect(`${error.category} ${diagnostic}`).toMatch(/stream|section|slot/i)
}

describe("compiled guest state", () => {
  it.each([
    { present: "initialState", body: "() => 0", missing: "reducer" },
    { present: "reducer", body: "(state) => state", missing: "initialState" },
  ])(
    "requires $missing when $present is the only state export",
    ({ present, body, missing }) => {
      expect(() =>
        compileTsxView(`${viewSource}\nexport const ${present} = ${body}`, {
          catalog,
        })
      ).toThrow(
        expect.objectContaining({
          code: "MISSING_EXPORT",
          message: expect.stringContaining(missing),
        })
      )
    }
  )

  it("rejects a host import referenced only in an uncalled helper", () => {
    const read = vi.fn(() => "HOST")
    expect(() =>
      compileTsxView(
        `
      import { read } from "data-service"
      const unused = () => read()
      ${stateSource}
    `,
        { catalog, extraImports: { "data-service": { read } } }
      )
    ).toThrow(
      expect.objectContaining({
        message: expect.stringMatching(
          /data-service[\s\S]*\bread\b|\bread\b[\s\S]*data-service/
        ),
      })
    )
    expect(read).not.toHaveBeenCalled()
  })

  it("allows an unused host import with the pair and used host imports without it", () => {
    const read = vi.fn(() => "HOST")
    const options = { catalog, extraImports: { "data-service": { read } } }
    const header = 'import { read } from "data-service"\n'
    expect(() => compileTsxView(header + stateSource, options)).not.toThrow()
    expect(read).not.toHaveBeenCalled()

    const stateless = compileTsxView(
      header + "export const View = () => <Text>{read()}</Text>",
      options
    )
    expect(stateless).not.toHaveProperty("initialState")
    expect(stateless).not.toHaveProperty("reducer")
    if (stateless.initialState !== undefined) {
      throw new Error("Expected a stateless view.")
    }
    expect(stateless.render()).toMatchObject({ children: ["HOST"] })
    expect(read).toHaveBeenCalledTimes(1)
  })

  it("requires explicit state and leaves the first argument as host data", () => {
    const view = compileStateful(`
      export const initialState = (data) => data === "throw" ? 1 / 0 : 99
      export const reducer = (state) => state
      export const View = (data, state) =>
        <Text>{data === undefined ? "missing" : data === "throw" ? data : data.state}:{state}</Text>
    `)
    expect(() =>
      Reflect.apply(view.render, view, [{ state: "host" }])
    ).toThrow()
    expect(() =>
      Reflect.apply(view.render, view, [undefined, undefined])
    ).toThrow()
    expect(view.render({ state: "host" }, 0)).toMatchObject({
      children: ["host", ":", "0"],
    })
    expect(view.render(undefined, 2)).toMatchObject({
      children: ["missing", ":", "2"],
    })
    expect(view.render("throw", 3)).toMatchObject({
      children: ["throw", ":", "3"],
    })
  })

  it("gives both transition outputs frozen JSON value semantics", () => {
    const view = compileStateful(`
      function shared() {
        const leaf = { zero: -0 }
        const list = [leaf, leaf]
        return { left: list, right: list }
      }
      export const initialState = () => shared()
      export const reducer = () => shared()
      export const View = (data, state) =>
        <Text>{state.left === state.right ? "shared" : "independent"}</Text>
    `)
    const initial = view.initialState(undefined)
    for (const snapshot of [initial, view.reducer(initial, { type: "next" })]) {
      expect(snapshot).toEqual({
        left: [{ zero: 0 }, { zero: 0 }],
        right: [{ zero: 0 }, { zero: 0 }],
      })
      if (
        snapshot === null ||
        typeof snapshot !== "object" ||
        !("left" in snapshot) ||
        !("right" in snapshot)
      ) {
        throw new Error("Expected a state record with two branches.")
      }
      const { left, right } = snapshot
      if (!Array.isArray(left) || !Array.isArray(right)) {
        throw new Error("Expected array branches in the state record.")
      }
      expect(left).not.toBe(right)
      expect(new Set([...left, ...right]).size).toBe(4)
      for (const node of [snapshot, left, right, ...left, ...right]) {
        expect(Object.isFrozen(node)).toBe(true)
      }
      expect(view.render(undefined, snapshot)).toEqual(
        view.render(undefined, JSON.parse(JSON.stringify(snapshot)))
      )
      expect(view.render(undefined, snapshot)).toMatchObject({
        children: ["independent"],
      })
    }
  })

  it.each([null, false, 0, "", "text", -0])(
    "accepts a scalar state root (%j)",
    (value) => {
      const view = compileStateful(`
      export const initialState = (data) => data
      export const reducer = (state, action) => action.payload
      ${viewSource}
    `)
      const expected = Object.is(value, -0) ? 0 : value
      expect(view.initialState(value)).toBe(expected)
      expect(view.reducer(null, { type: "replace", payload: value })).toBe(
        expected
      )
    }
  )

  it("rejects undefined from the initializer or reducer", () => {
    const view = compileStateful(`
      export function initialState() {}
      export function reducer() {}
      ${viewSource}
    `)
    expect(() => view.initialState(undefined)).toThrow()
    expect(() => view.reducer(0, { type: "next" })).toThrow()
  })

  it("bounds expanded state size even when most of the structure is shared", () => {
    const view = compileStateful(
      `
      function shared() {
        const leaf = [0, 0, 0, 0, 0, 0, 0, 0]
        const branch = [leaf, leaf, leaf, leaf, leaf, leaf, leaf, leaf]
        return [branch, branch, branch, branch, branch, branch, branch, branch]
      }
      export const initialState = () => shared()
      export const reducer = () => shared()
      ${viewSource}
    `,
      256
    )
    expect(() => view.initialState(undefined)).toThrow()
    expect(() => view.reducer(0, { type: "next" })).toThrow()
  })
})

describe("stateless section admission", () => {
  it("emits a section error without replacing the accepted streamed revision", async () => {
    const render = vi.fn(() => "Accepted")
    const accepted =
      'import { render } from "host"\nexport const View = () => <Text>{render()}</Text>'
    const frame = (source: string) => `\`\`\`tsx main\n${source}\n\`\`\`\n`
    const events = []
    for await (const event of streamTsxSections(
      [frame(accepted), frame(stateSource), frame(accepted)],
      { catalog, slots: ["main"], extraImports: { host: { render } } }
    )) {
      events.push(event)
    }
    const [layout, first, rejected, repeated] = events
    expect(events).toHaveLength(4)
    expect(layout).toEqual({ type: "layout", slots: ["main"] })
    expect(first).toMatchObject({
      type: "section",
      id: "main",
      tree: { children: ["Accepted"] },
    })
    expect(rejected).toMatchObject({ type: "section-error", id: "main" })
    if (rejected?.type === "section-error") {
      expectSectionDiagnostic(rejected.error)
    }
    expect(repeated).toEqual(first)
    expect(render).toHaveBeenCalledTimes(1)
  })

  it("rejects a stateful dashboard widget while resolving a stateless sibling", async () => {
    const result = await resolveDashboardSlots({
      catalog,
      slots: ["stateful", "stateless"],
      maxAttempts: 1,
      generate: ({ id }) => (id === "stateful" ? stateSource : viewSource),
    })
    expect([...result.resolved.keys()]).toEqual(["stateless"])
    expect([...result.errors.keys()]).toEqual(["stateful"])
    expectSectionDiagnostic(result.errors.get("stateful")!)
  })
})
