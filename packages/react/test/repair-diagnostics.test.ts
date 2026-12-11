import { compile, Ts0Error } from "@ts0/core"
import { describe, expect, it } from "vitest"
import {
  CatalogError,
  compileTsxView,
  defineCatalog,
  formatRenderError,
  prop,
  resolveDashboardSlots,
  streamTsxSections,
} from "../src/index.js"
import { compileStatelessView } from "./compile-stateless-view.js"

const catalog = defineCatalog({
  components: {
    Panel: { children: true },
    Button: {
      props: {
        onPress: prop.optional(prop.action()),
        label: prop.optional(prop.string()),
      },
    },
    div: { props: { className: prop.string() }, children: true },
  },
})

const closure = {
  code: "UNSAFE_DATA",
  category: "unsafe-data",
  phase: "guest-result",
} as const
const actionSource = "export const View = () =>\n  <Button onPress={() => 1} />"
const actionFix = 'onPress={{ type: "save" }}'
const actionError = {
  ...closure,
  message:
    'Pass data, not a function at <Button> prop "onPress", e.g. { type: "save" }.',
  span: { line: 2, column: 3 },
}

function formatted(run: () => unknown) {
  try {
    run()
  } catch (error) {
    return formatRenderError(error)
  }
  return expect.unreachable("Expected the guest edit to be rejected.")
}

describe("guest edit repair", () => {
  it.each([new Error("Sample callback detail"), "Sample callback detail"])(
    "formats an unknown host failure generically",
    (failure) => {
      expect(formatRenderError(failure)).toEqual({
        code: "RENDER_ERROR",
        category: "runtime",
        message: "Could not render the TSX view.",
      })
    }
  )

  it("classifies custom parser failures and keeps the originating JSX span", () => {
    const failure = new CatalogError("TEXT_LIMIT", "Sample parser detail", {
      line: 52,
      column: 10,
    })
    const custom = defineCatalog({
      components: {
        Metric: {
          props: {
            value: {
              parse() {
                throw failure
              },
            },
          },
        },
      },
    })
    const source = 'export const View = () =>\n  <Metric value="test" />'
    expect(
      formatted(() =>
        compileStatelessView(source, { catalog: custom }).render()
      )
    ).toEqual({
      code: "INVALID_PROP",
      category: "catalog",
      message:
        '<Metric>: invalid value for prop "value": The schema rejected the value.',
      span: { line: 2, column: 3 },
    })
    expect(failure.message).toBe("Sample parser detail")
  })
  it("identifies a direct JSX prop and suggests plain data", () => {
    expect(
      formatted(() => compileStatelessView(actionSource, { catalog }).render())
    ).toEqual(actionError)
    const source = actionSource.replace("onPress={() => 1}", actionFix)
    expect(compileStatelessView(source, { catalog }).render()).toMatchObject({
      type: "Button",
      actions: { onPress: { type: "save" } },
    })
  })

  it.each([
    ["undefined", actionError.message],
    ["1", 'Pass data, not a function at field "onPress".'],
  ])(
    "recognizes a descriptor using the fields that survive conversion (%s)",
    (extra, message) => {
      const source = `export const View = () => ({ type: "Button", props: { onPress: () => 1 }, children: [], extra: ${extra} })`
      expect(
        formatted(() => compileStatelessView(source, { catalog }).render())
      ).toEqual({ ...closure, message })
    }
  )

  it("leaves a nested closure at its own field rather than the enclosing prop", () => {
    const source =
      "export const View = () => <Button label={{ inner: () => 1 }} />"
    expect(
      formatted(() => compileStatelessView(source, { catalog }).render())
    ).toMatchObject({
      ...closure,
      message: 'Pass data, not a function at field "inner".',
    })
  })

  it("preserves a foreign error rethrown by a host import", () => {
    const foreign = compile(
      "export const Elsewhere = () => <Button onPress={() => 1} />",
      {
        jsx: true,
        imports: { ui: { Button: "Button" } },
        implicitImports: { ui: ["Button"] },
      }
    )
    let original: unknown
    try {
      foreign.call("Elsewhere")
    } catch (error) {
      original = error
    }
    const view = compileStatelessView(
      'import { read } from "host"; export const View = () => read()',
      {
        catalog,
        extraImports: {
          host: {
            read() {
              throw original
            },
          },
        },
      }
    )
    expect(original).toBeInstanceOf(Ts0Error)
    const info = formatRenderError(original)
    try {
      view.render()
      expect.unreachable("Expected the foreign exception.")
    } catch (error) {
      expect(error).toBe(original)
      expect(formatRenderError(error)).toEqual(info)
    }
  })

  const top = "export const View = () =>\n  <div className={99} />"
  const nested =
    "export const View = () =>\n  <Panel>\n    <div className={99} />\n  </Panel>"
  const copied =
    "export const View = () => {\n  const node = <div className={99} />\n  return <Panel>{{ ...node }}</Panel>\n}"
  const handBuilt =
    'export const View = () => ({ type: "div", props: { className: 99 }, children: [] })'
  const invalidProp =
    '<div>: invalid value for prop "className": Expected a string.'

  it.each([
    ["top-level", top, "div", "", { line: 2, column: 3 }],
    ["nested", nested, "Panel", "[0] ", { line: 3, column: 5 }],
    ["copied", copied, "Panel", "[0] ", { line: 3, column: 10 }],
    ["hand-built", handBuilt, "div", "", undefined],
  ] as const)(
    "locates an invalid %s intrinsic descriptor",
    (_, source, type, at, span) => {
      expect(
        formatted(() => compileStatelessView(source, { catalog }).render())
      ).toEqual({
        code: "INVALID_PROP",
        category: "catalog",
        message: at + invalidProp,
        ...(span === undefined ? {} : { span }),
      })
      expect(
        compileStatelessView(source.replace("99", '"ok"'), { catalog }).render()
      ).toMatchObject({ type })
    }
  )

  describe("admission position", () => {
    const rows = defineCatalog({
      components: {
        List: { children: true },
        Row: { children: true },
        Popover: { props: { label: prop.string() } },
      },
    })
    const detail =
      '<Popover>: invalid value for prop "label": Expected a string.'
    const data = [{ id: "p-north" }, { id: "p-south-home", label: 7 }]
    const failure = (source: string, input: unknown = data) =>
      formatted(() =>
        compileStatelessView(source, { catalog: rows }).render(input as never)
      )

    it("names the key of a failing mapped row", () => {
      const source =
        "export const View = (rows) =>\n  <List>\n    {rows.map((row) => <Popover key={row.id} label={row.label ?? row.id} />)}\n  </List>"
      expect(failure(source)).toEqual({
        code: "INVALID_PROP",
        category: "catalog",
        message: `key="p-south-home" ${detail}`,
        span: { line: 3, column: 24 },
      })
      expect(
        failure(source, [{ id: "k".repeat(300), label: 7 }])
      ).toMatchObject({ message: `key="${"k".repeat(40)}"… ${detail}` })
    })

    it("gives the child index path of an unkeyed row", () => {
      expect(
        failure(
          "export const View = (rows) =>\n  <List>\n    <Row>\n      first{rows.map((row) => <Popover label={row.label ?? row.id} />)}\n    </Row>\n  </List>"
        )
      ).toMatchObject({
        message: `[0] [2] ${detail}`,
        span: { line: 4, column: 31 },
      })
      expect(
        failure(
          "export const View = (rows) =>\n  rows.map((row) => <Popover label={row.label ?? row.id} />)"
        )
      ).toMatchObject({ message: `[1] ${detail}` })
    })

    it("names the nearest keyed ancestor and the path below it", () => {
      expect(
        failure(
          "export const View = (rows) =>\n  <List>\n    {rows.map((row) => <Row key={row.id}><Row>a<Popover label={row.label ?? row.id} /></Row></Row>)}\n  </List>"
        )
      ).toMatchObject({
        message: `key="p-south-home" [0] [1] ${detail}`,
        span: { line: 3, column: 48 },
      })
    })

    it("names every keyed record of a nested map and keeps the nearest", () => {
      const grid = [
        { id: "r1", cells: ["a"] },
        { id: "r2", cells: ["a", 7] },
      ]
      expect(
        failure(
          "export const View = (rows) =>\n  <List>\n    {rows.map((row) => <Row key={row.id}>{row.cells.map((cell, i) => <Popover key={i} label={cell} />)}</Row>)}\n  </List>",
          grid
        )
      ).toMatchObject({ message: `key="r2" key="1" ${detail}` })
      let deep: unknown = { type: "Popover", props: { label: 7 }, children: [] }
      for (let key = 0; key < 12; key += 1) {
        deep = { type: "Row", props: { key }, children: [deep] }
      }
      expect(formatted(() => rows.validateTree(deep))).toMatchObject({
        message: `${[6, 5, 4, 3, 2, 1, 0].map((key) => `key="${key}" `).join("")}[0] ${detail}`,
      })
    })

    it("names the key when the row's props fail their snapshot", () => {
      const limited = defineCatalog({
        components: {
          List: { children: true },
          Popover: { props: { label: prop.string() } },
        },
        limits: { maxTextLength: 8 },
      })
      const source =
        "export const View = (rows) =>\n  <List>\n    {rows.map((row) => <Popover key={row.id} label={row.label} />)}\n  </List>"
      expect(
        formatted(() =>
          compileStatelessView(source, { catalog: limited }).render([
            { id: "a", label: "ok" },
            { id: "b", label: "far too long" },
          ] as never)
        )
      ).toMatchObject({
        code: "TEXT_LIMIT",
        message: expect.stringMatching(/^key="b" /),
      })
      const getter = { type: "Popover", props: {}, children: [] }
      Object.defineProperty(getter.props, "key", {
        enumerable: true,
        get: () => expect.unreachable("The key getter must not run."),
      })
      expect(formatted(() => limited.validateTree([getter]))).toMatchObject({
        code: "UNSAFE_TREE",
        message: expect.stringMatching(/^\[0\] /),
      })
    })

    it("locates a hand-built descriptor without a span", () => {
      const popover = { type: "Popover", props: { label: 7 }, children: [] }
      const seed = (key?: number) => ({
        type: "List",
        props: {},
        children: [
          "a",
          {
            type: "Row",
            props: key === undefined ? {} : { key },
            children: [popover],
          },
        ],
      })
      expect(formatted(() => rows.validateTree(seed()))).toEqual({
        code: "INVALID_PROP",
        category: "catalog",
        message: `[1] [0] ${detail}`,
      })
      expect(formatted(() => rows.validateTree(seed(4)))).toEqual({
        code: "INVALID_PROP",
        category: "catalog",
        message: `key="4" [0] ${detail}`,
      })
    })
  })

  it("reports an unlocated prop error when admitting a serialized seed", () => {
    const seed: unknown = JSON.parse(
      '{"type":"div","props":{"className":99},"children":[]}'
    )
    expect(formatted(() => catalog.validateTree(seed))).toEqual({
      code: "INVALID_PROP",
      category: "catalog",
      message: invalidProp,
    })
    expect(
      catalog.validateTree(
        JSON.parse('{"type":"div","props":{"className":"ok"},"children":[]}')
      )
    ).toMatchObject({ props: { className: "ok" } })
  })

  it("repairs both import forms without treating relative module keys specially", () => {
    const setup = 'export const View = () => <div className="ok">{x()}</div>'
    const sideEffect = `import "./guest"\n${setup.replace("{x()}", "")}`
    expect(
      formatted(() => compileStatelessView(sideEffect, { catalog }))
    ).toEqual({
      code: "DISALLOWED_SYNTAX",
      category: "syntax",
      message: "Remove side-effect imports.",
      span: { line: 1, column: 8 },
    })
    expect(
      compileStatelessView(sideEffect.split("\n")[1]!, { catalog }).render()
    ).toMatchObject({ type: "div" })
    const named = `import { x } from "./guest"\n${setup}`
    expect(formatted(() => compileStatelessView(named, { catalog }))).toEqual({
      code: "UNKNOWN_IMPORT",
      category: "capability",
      message: 'Ask the host for "x" from "./guest" or inline it.',
      span: { line: 1, column: 10 },
    })
    for (const view of [
      compileStatelessView(named, {
        catalog,
        extraImports: { "./guest": { x: () => 42 } },
      }),
      compileStatelessView(`const x = () => 42\n${setup}`, { catalog }),
    ]) {
      expect(view.render()).toMatchObject({ children: ["42"] })
    }
  })

  it("suggests aliasing a top-level function export", () => {
    const source = `const shared = () => 1
export const initialState = shared
export const reducer = (state) => state
export const View = (_, state) => <div className="ok">{state}</div>`
    const alias = "export { shared as initialState }"
    expect(formatted(() => compileStatelessView(source, { catalog }))).toEqual({
      code: "MISSING_EXPORT",
      category: "binding",
      message: `Cannot export "initialState": only functions can be exported. Use ${alias}.`,
      span: { line: 2, column: 14 },
    })
    const repaired = compileTsxView(
      source.replace("export const initialState = shared", alias),
      { catalog }
    )
    if (repaired.initialState === undefined) {
      return expect.unreachable("Expected an initialState export.")
    }
    expect(repaired.render(undefined, repaired.initialState())).toMatchObject({
      children: ["1"],
    })
  })

  it("uses a bounded alias template for an oversized identifier", () => {
    const name = "x".repeat(8000)
    const source = `const ${name} = () => 1\nexport const state = ${name}`
    expect(formatted(() => compile(source))).toMatchObject({
      code: "MISSING_EXPORT",
      message:
        'Cannot export "state": only functions can be exported. Use export { fn as name }.',
      span: { line: 2, column: 14 },
    })
    expect(
      compile(`const ${name} = () => 1\nexport { ${name} as state }`).call(
        "state"
      )
    ).toBe(1)
  })

  it.each([
    ["+", '"x"', "x3"],
    ["-", "8", "5"],
    ["*", "8", "24"],
    ["/", "8", String(8 / 3)],
    ["%", "8", "2"],
    ["&&", "8", "3"],
    ["||", "0", "3"],
    ["??", "null", "3"],
  ])("preserves RHS grouping when rewriting %s=", (op, initial, result) => {
    const original = `n ${op}= a + b`
    const replacement = `n = n ${op} (a + b)`
    const source = `export const View = () => { let n = ${initial}; const a = 1; const b = 2; ${original}; return <div className="x">{n}</div> }`
    expect(formatted(() => compileStatelessView(source, { catalog }))).toEqual({
      code: "DISALLOWED_SYNTAX",
      category: "syntax",
      message: `For let n, use ${replacement}.`,
      span: { line: 1, column: source.indexOf(`${op}=`) + 1 },
    })
    const repaired = compileStatelessView(
      source.replace(original, replacement),
      {
        catalog,
      }
    )
    expect(repaired.render()).toMatchObject({ children: [result] })
  })

  it("delivers the repair to the resolver and the intrinsic span to the stream", async () => {
    const result = await resolveDashboardSlots({
      slots: ["main"],
      catalog,
      maxAttempts: 2,
      generate({ attempt, feedback }) {
        if (attempt === 1) {
          return actionSource
        }
        expect(feedback).toEqual(actionError)
        return actionSource.replace("onPress={() => 1}", actionFix)
      },
    })
    expect(result.resolved.get("main")?.tree).toMatchObject({
      actions: { onPress: { type: "save" } },
    })
    const fence = "```"
    const chunks = [`${fence}tsx main\n${nested}\n${fence}\n`]
    const stream = streamTsxSections(chunks, { catalog, slots: ["main"] })
    expect((await stream.next()).value).toMatchObject({ type: "layout" })
    expect((await stream.next()).value).toEqual({
      type: "section-error",
      id: "main",
      documentSpan: { line: 4, column: 5 },
      error: {
        code: "INVALID_PROP",
        category: "catalog",
        message: `[0] ${invalidProp}`,
        span: { line: 3, column: 5 },
      },
    })
    expect((await stream.next()).done).toBe(true)
  })

  it.each([
    "const [n, setN] = useState(0)",
    "useEffect(() => 1)",
    "const v = useMemo(() => 1)",
    "const cb = useCallback(() => 1)",
    "const r = useRef(0)",
    'dispatch({ type: "save" })',
  ])("explains the view model when a view reaches for a hook: %s", (line) => {
    const source = `export const View = () => {\n  ${line}\n  return <Panel />\n}`
    expect(() => compileTsxView(source, { catalog })).toThrow(
      expect.objectContaining({
        code: "UNKNOWN_IDENTIFIER",
        message: expect.stringMatching(
          /^Unknown identifier "\w+"\. No hooks in ts0 views: export initialState and reducer, and bind handlers as \{ type, payload \}\.$/
        ),
        span: { line: 2, column: expect.any(Number) },
      })
    )
  })

  it("leaves other unknown identifiers without the hooks hint", () => {
    expect(() =>
      compileTsxView("export const View = () => <Panel>{missing}</Panel>", {
        catalog,
      })
    ).toThrow(
      expect.objectContaining({ message: 'Unknown identifier "missing".' })
    )
  })

  it("points a handler on a plain element to an interactive component", () => {
    const view = compileStatelessView(
      'export const View = () => <div className="a" onClick={{ type: "save" }} />',
      { catalog }
    )
    expect(() => view.render()).toThrow(
      expect.objectContaining({
        message:
          '<div>: prop "onClick" is forbidden. Use an interactive catalog component instead.',
      })
    )
    expect(() =>
      compileStatelessView(
        'export const View = () => <div className="a" ref="x" />',
        { catalog }
      ).render()
    ).toThrow(
      expect.objectContaining({ message: '<div>: prop "ref" is forbidden.' })
    )
  })
})
