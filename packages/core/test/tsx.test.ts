import { describe, expect, it } from "vitest"
import { resolveLimits } from "../src/errors.js"
import { compile, currentCallSpan, Ts0Error } from "../src/index.js"
import { scan } from "../src/scan.js"
import type { Arg, CompileOptions, Data } from "../src/index.js"

const view = (body: string, args: readonly Arg[] = []) =>
  compile(`export const View = (name, show) => ${body}`, { jsx: true }).call(
    "View",
    args
  )

describe("guest JSX provenance", () => {
  it("validates the opt-in at the boundary without invoking accessors", () => {
    const source = "export const View = () => <i/>"
    const invalid = expect.objectContaining({ code: "INVALID_INPUT" })
    for (const options of [
      { jsxCallSites: true },
      { jsx: true, jsxCallSites: 1 },
      {
        jsx: true,
        get jsxCallSites() {
          throw new Error("read getter")
        },
      },
    ]) {
      expect(() => compile(source, options as CompileOptions)).toThrow(invalid)
    }
  })

  it("bounds recursive call chains by the guest stack and charges only opted-in frames", () => {
    const source = [
      "function Nest({ n }) { return n ? <Nest n={n-1}/> : <i/> }",
      "export const View = n => <Nest n={n}/>",
    ].join("\n")
    const plain = compile(source, { jsx: true })
    const tracked = compile(source, { jsx: true, jsxCallSites: true })
    const base = plain.callWithMetrics("View", [6])
    const result = tracked.callWithMetrics("View", [6])
    const sites = tracked.jsxElementSpan(result.value as object)!.callSites!
    expect(sites).toHaveLength(7)
    expect(sites.slice(0, -1)).toEqual(Array(6).fill({ line: 1, column: 35 }))
    expect(sites[6]).toEqual({ line: 2, column: 26 })
    expect(result.metrics.peakMemory).toBe(base.metrics.peakMemory + 7)
    const limits = { maxMemory: base.metrics.peakMemory }
    expect(() =>
      compile(source, { jsx: true, limits }).call("View", [6])
    ).not.toThrow()
    expect(() =>
      compile(source, { jsx: true, jsxCallSites: true, limits }).call(
        "View",
        [6]
      )
    ).toThrow(expect.objectContaining({ code: "MEMORY_LIMIT" }))
    expect(() => tracked.call("View", [1000])).toThrow(
      expect.objectContaining({ code: "STACK_OVERFLOW" })
    )
  })

  it.each(["1", "undefined"])(
    "locates original host arguments with prop value %s",
    (value) => {
      const source = [
        'import { Text, echo } from "ui"',
        "const Label = () => <Text value={" + value + "}/>",
        "export const View = () => echo(<Label/>)",
      ].join("\n")
      let received!: object
      const program = compile(source, {
        jsx: true,
        jsxCallSites: true,
        imports: {
          ui: {
            Text: "text",
            echo: (arg) => {
              received = arg as object
              return arg
            },
          },
        },
      })
      const raw = program.call("View") as object
      const origin = {
        line: 2,
        column: 21,
        callSites: [{ line: 3, column: 32 }],
      }
      expect(program.jsxElementSpan(received)).toEqual(origin)
      expect(program.jsxElementSpan(raw)).toEqual(
        value === "1" ? origin : undefined
      )
      expect(Object.keys(raw)).toEqual(["type", "props", "children"])
      expect(program.jsxElementSpan({ ...raw })).toBeUndefined()
    }
  )
})

describe("bounded assertion lookahead", () => {
  it("rejects every list still open at an earlier probe's window", () => {
    const body = "a as A<" + " ".repeat(4085) + "a as B<Long>, a"
    const { tokens } = scan(
      `export function f(a,b){return [${body}]}`,
      resolveLimits(),
      true
    )
    expect(
      tokens
        .filter((token) => token.kind === "<")
        .map((token) => token.comparison)
    ).toEqual([true, true])
  })

  it("checks a cached function-type close using its own lookahead window", () => {
    const body =
      "a as A<" + " ".repeat(4080) + "a as <T>" + " ".repeat(10) + "() && b"
    const { tokens } = scan(
      `export function f(a,b){return [${body}]}`,
      resolveLimits(),
      true
    )
    expect(
      tokens
        .filter((token) => token.kind === "<")
        .map((token) => token.comparison ?? false)
    ).toEqual([true, false])
  })

  it.each([65_536, 262_144])(
    "scans adversarial shapes linearly (%i)",
    (size) => {
      const options = { jsx: true, limits: { maxSourceLength: size } }
      const plain =
        "export function f(a,b){return [" +
        "a,".repeat(Math.floor((size - 40) / 2)) +
        "a]}"
      const repeated =
        "export function f(a,b){return [" +
        "a as b<a,".repeat(Math.floor((size - 40) / 9)) +
        "a]}"
      const depth = Math.floor((size - 50) / 3)
      const nested =
        "export function f(x){return x as " +
        "A<".repeat(depth) +
        "A" +
        ">".repeat(depth) +
        "}"
      function measure(source: string, expected?: string): number {
        let fastest = Infinity
        for (let i = 0; i < 3; i++) {
          const start = performance.now()
          let code: string | undefined
          try {
            compile(source, options)
          } catch (error) {
            expect(error).toBeInstanceOf(Ts0Error)
            code = (error as Ts0Error).code
          }
          fastest = Math.min(fastest, performance.now() - start)
          expect(code).toBe(expected)
        }
        return fastest
      }
      const baseline = measure(plain)
      expect(measure(repeated)).toBeLessThan(baseline * 20)
      expect(measure(nested, "DEPTH_LIMIT")).toBeLessThan(baseline * 20)
    }
  )

  it.each([
    ["x as A<x as B<C> && b", [true, false]],
    ["x as A<x as B<> && b", [true, true]],
    ["x as A<x as <T> && b", [true, true]],
    ["x as A<x as <T>() && b", [true, false]],
    ["x as A<{a: x as B<C; D>} && b", [true, true]],
  ] as const)("keeps independent decisions for %s", (body, comparisons) => {
    const { tokens } = scan(
      `export function f(x,b){return ${body}}`,
      resolveLimits(),
      true
    )
    expect(
      tokens
        .filter((token) => token.kind === "<")
        .map((token) => token.comparison ?? false)
    ).toEqual(comparisons)
  })

  it("recognizes quoted literal types and leaves backticks to expression scanning", () => {
    const { tokens } = scan(
      'x as Box<"note">; x as Text < `note ${label}` > 0',
      resolveLimits(),
      true
    )
    expect(
      tokens
        .filter((token) => token.kind === "<")
        .map((token) => token.comparison ?? false)
    ).toEqual([false, true])
  })
})

describe("native TSX", () => {
  it("lowers a JSX-only import and attaches the opening tag position to its record", () => {
    const source = `import { Panel as Card } from "ui"
export function View() {
  const original = <Card {...{ children: ["fallback"], title: "Hi" }}>Body</Card>
  return { original, copy: { ...original }, guestKeys: Object.keys(original) }
}`
    const imports = { ui: { Panel: "panel" } }
    const program = compile(source, { jsx: true, imports })
    imports.ui.Panel = "changed"
    const { original, copy, guestKeys } = program.call("View") as {
      original: object
      copy: object
      guestKeys: string[]
    }
    expect(program.imports).toEqual([{ module: "ui", name: "Panel" }])
    expect(original).toEqual({
      type: "panel",
      props: { title: "Hi" },
      children: ["Body"],
    })
    expect(guestKeys).toEqual(["type", "props", "children"])
    expect(copy).toEqual(original)
    const span = { line: 3, column: 20 }
    expect(program.jsxElementSpan(original)).toEqual(span)
    expect(Object.isFrozen(program.jsxElementSpan(original))).toBe(true)
    expect(program.jsxElementSpan(copy)).toBeUndefined()
    expect(
      program.jsxElementSpan(JSON.parse(JSON.stringify(original)))
    ).toBeUndefined()
    const sameSource = compile(source, { jsx: true, imports })
    expect(sameSource.jsxElementSpan(original)).toBeUndefined()
    expect(
      sameSource.jsxElementSpan(
        (sameSource.call("View") as { original: object }).original
      )
    ).toEqual(span)
  })

  it.each(["Card", "Card({})", "<Card.Part />"])(
    "rejects a JSX-only import used as %s",
    (expression) => {
      expect(() =>
        compile(`export const View = () => ${expression}`, {
          jsx: true,
          imports: { ui: { Card: "Card" } },
          implicitImports: { ui: ["Card"] },
        })
      ).toThrow(
        expect.objectContaining({
          code: "IMPORT_NOT_VALUE",
          message: 'Import "Card" can only be used as a JSX tag. Use <Card />.',
          span: { line: 1, column: expression.startsWith("<") ? 28 : 27 },
        })
      )
    }
  )

  it.each([undefined, false])(
    "rejects element type imports with jsx: %s",
    (jsx) => {
      expect(() =>
        compile("export const run = () => 1", {
          jsx,
          imports: { ui: { Card: "Card" } },
        })
      ).toThrow(
        expect.objectContaining({
          code: "INVALID_INPUT",
          message:
            'JSX element type import "Card" from "ui" requires options.jsx: true.',
        })
      )
    }
  )

  it("keeps static dependency names while separating tag bindings from calls and shadowing", () => {
    const program = compile(
      `
      import { Card as Tile, Card as Box, Make } from "ui"
      const item = <Tile>{false}</Tile>
      function Local(Card) { return <Card /> }
      export const View = () => [
        item, <Box children={null} />, <Make />, Local(() => "local"),
        <span />, <>text</>,
      ]
    `,
      {
        jsx: true,
        imports: { ui: { Card: "Card", Make: () => "host", Unused: "Unused" } },
        implicitImports: { ui: ["Card", "Unused"] },
      }
    )
    expect(program.imports).toEqual([
      { module: "ui", name: "Card" },
      { module: "ui", name: "Make" },
    ])
    const values = program.call("View") as readonly [
      object,
      object,
      string,
      string,
      object,
      object,
    ]
    expect(values).toEqual([
      { type: "Card", props: {}, children: [false] },
      { type: "Card", props: {}, children: [null] },
      "host",
      "local",
      { type: "span", props: {}, children: [] },
      { type: null, props: {}, children: ["text"] },
    ])
    expect(program.jsxElementSpan(values[0])).toEqual({ line: 3, column: 20 })
    expect(program.jsxElementSpan(values[4])).toEqual({ line: 7, column: 9 })
    expect(program.jsxElementSpan(values[5])).toBeUndefined()
  })

  it.each(["<div />", "<div omitted={undefined} />"])(
    "locates %s only in the program that created it",
    (element) => {
      const source = `export const View = () => {
  const node = ${element}
  return [node, { ...node }]
}`
      const program = compile(source, { jsx: true })
      const [original, copy] = program.call("View") as readonly [object, object]
      expect(program.jsxElementSpan(original)).toEqual({ line: 2, column: 16 })
      expect(program.jsxElementSpan(copy)).toBeUndefined()
      expect(
        program.jsxElementSpan(JSON.parse(JSON.stringify(original)))
      ).toBeUndefined()
      expect(
        compile(source, { jsx: true }).jsxElementSpan(original)
      ).toBeUndefined()
    }
  )

  it("preserves raw catalog prop keys and JSX child data until boundary conversion", () => {
    const program = compile(
      `
      export function View() {
        const node = <Box unused={undefined}>{[0, [null, false, "x"]]}</Box>
        return { node, keys: Object.keys(node.props), first: typeof node.children[0] }
      }
    `,
      {
        jsx: true,
        imports: { ui: { Box: "Box" } },
        implicitImports: { ui: ["Box"] },
      }
    )
    expect(program.call("View")).toEqual({
      node: { type: "Box", props: {}, children: [0, [null, false, "x"]] },
      keys: ["unused"],
      first: "number",
    })
  })

  it("keeps call-site and record locations distinct through nested host calls", () => {
    const calls: unknown[] = []
    const preserve = (value: Arg) => {
      calls.push(currentCallSpan())
      return value
    }
    const program = compile(
      `
      import { Card, keep } from "ui"
      export const View = () => keep(keep(<Card />))
    `,
      { jsx: true, imports: { ui: { Card: "Card", keep: preserve } } }
    )
    const record = program.call("View") as object
    expect(calls).toEqual([
      { line: 3, column: 38 },
      { line: 3, column: 33 },
    ])
    expect(program.jsxElementSpan(record)).toEqual({ line: 3, column: 43 })
    expect(currentCallSpan()).toBeUndefined()
  })

  it("suggests close imported JSX components without changing bare identifier errors", () => {
    const options = {
      jsx: true,
      imports: { ui: { Widget: () => null, Label: () => null } },
      implicitImports: { ui: ["Widget"] },
    }
    const source = 'import { Label as WidgetLabel } from "ui"\n'
    expect(() =>
      compile(source + "export const View = () => <Widgte />", options)
    ).toThrow(
      expect.objectContaining({
        code: "UNKNOWN_IDENTIFIER",
        message: expect.stringMatching(/Unknown component <Widgte>.*<Widget>/),
        span: { line: 2, column: 28 },
      })
    )
    expect(() =>
      compile(source + "export const View = () => <Unknown.Part />", options)
    ).toThrow(
      "Unknown component <Unknown.Part>. Declare it as a component or import it."
    )
    expect(() =>
      compile(source + "export const View = () => Widgte", options)
    ).toThrow('Unknown identifier "Widgte".')
  })

  it("coerces undefined JSX children at every array depth", () => {
    expect(
      view("<>Hi {name.missing}{undefined}{0}{show && <div />}{''}</>", [
        {},
        false,
      ])
    ).toEqual({
      type: null,
      props: {},
      children: ["Hi ", null, null, 0, false, ""],
    })
    const program = compile(
      "export const View = (d, show) => <Box>{[d.missing, [show && <span />, [undefined]]]}</Box>",
      {
        jsx: true,
        imports: { ui: { Box: (props) => props as Data } },
        implicitImports: { ui: ["Box"] },
      }
    )
    expect(program.call("View", [{}, false])).toEqual({
      children: [null, [false, [null]]],
    })
  })

  it("normalizes children passed to and returned by guest components", () => {
    const program = compile(
      `
      function Empty() { return undefined }
      function Group({ children }) { return [children, [undefined, "text"]] }
      function IsEmpty({ children }) { return children === null }
      export const View = (d) => <div><Empty /><Group>{d.missing}</Group></div>
      export const Single = (d) => <IsEmpty>{d.missing}</IsEmpty>
    `,
      { jsx: true }
    )
    expect(program.call("View", [{}])).toEqual({
      type: "div",
      props: {},
      children: [null, [null, [null, "text"]]],
    })
    expect(program.call("Single", [{}])).toBe(true)
  })

  it.each([
    "[undefined]",
    "<div items={[undefined]} />",
    "<Box items={[undefined]} />",
    "<div>{[{ items: [undefined] }]}</div>",
  ])(
    "rejects arrays containing undefined outside JSX children in %s",
    (body) => {
      const program = compile(`export const View = () => ${body}`, {
        jsx: true,
        imports: { ui: { Box: (props) => props as Data } },
        implicitImports: { ui: ["Box"] },
      })
      expect(() => program.call("View")).toThrow(
        expect.objectContaining({ code: "UNSAFE_DATA" })
      )
    }
  )

  it("resolves implicit JSX names behind local, captured, and explicit bindings", () => {
    const host = (name: string) => () => name
    const source = `
      import { Badge as Explicit, Text as ImportedText } from "@ui"
      import { Badge } from "other"
      function Card() { return "local function" }
      export function View() {
        const Text = () => "captured"
        const render = () => <><Text /><Card /><Badge /><Explicit /><ImportedText /><Caption /><Caption /></>
        return render()
      }
    `
    const program = compile(source, {
      jsx: true,
      imports: {
        "@ui": {
          Badge: host("ui badge"),
          Caption: host("caption"),
          Card: host("ui card"),
          Text: host("ui text"),
          Unused: host("unused"),
        },
        other: { Badge: host("other badge") },
      },
      implicitImports: {
        "@ui": ["Badge", "Caption", "Card", "Text", "Unused"],
      },
    })
    expect(program.call("View")).toMatchObject({
      children: [
        "captured",
        "local function",
        "other badge",
        "ui badge",
        "ui text",
        "caption",
        "caption",
      ],
    })
    expect(program.imports).toEqual([
      { module: "@ui", name: "Badge" },
      { module: "@ui", name: "Caption" },
      { module: "@ui", name: "Text" },
      { module: "other", name: "Badge" },
    ])
  })

  it("is opt-in and accepts only an own boolean option", () => {
    const source = "export const View = () => <div />"
    expect(() => compile(source)).toThrow(
      expect.objectContaining({ code: "UNSUPPORTED_TYPE" })
    )
    expect(() => compile(source, { jsx: false })).toThrow(
      expect.objectContaining({ code: "UNSUPPORTED_TYPE" })
    )
    expect(() =>
      compile(source, { jsx: "yes" } as unknown as CompileOptions)
    ).toThrow(expect.objectContaining({ code: "INVALID_INPUT" }))
    expect(() =>
      compile(source, {
        get jsx(): boolean {
          throw new Error("never read")
        },
      })
    ).toThrow(expect.objectContaining({ code: "INVALID_INPUT" }))
    expect(compile(source, { jsx: true }).call("View")).toEqual({
      type: "div",
      props: {},
      children: [],
    })
  })

  it("preserves JSX text, decodes entities and drops multiline layout whitespace", () => {
    expect(
      view(
        `<div aria-label='A &quot;quote&quot;' data-testid="item">
      <span>Don't panic / 42 😺</span>
      <span>   hello   </span>
      <span>Hello {name}!</span>
      <span>
        multi
        line
      </span>
      <span>&amp;&lt;&gt;&quot;&apos;&nbsp;&#39;&#x27;&#x1F600;</span>
      {/* skip this */}
    </div>`,
        ["Sam"]
      )
    ).toEqual({
      type: "div",
      props: { "aria-label": 'A "quote"', "data-testid": "item" },
      children: [
        { type: "span", props: {}, children: ["Don't panic / 42 😺"] },
        { type: "span", props: {}, children: ["   hello   "] },
        { type: "span", props: {}, children: ["Hello ", "Sam", "!"] },
        { type: "span", props: {}, children: ["multi line"] },
        { type: "span", props: {}, children: ["&<>\"'\u00a0''😀"] },
      ],
    })
  })

  it("normalizes component children and respects attribute and spread order", () => {
    const program = compile(
      `
      import { Card } from "@ui"
      const extra = { id: 2, children: "spread" }
      export const View = () => <>
        <Card id={1} {...extra} enabled {/* note */} />
        <Card {...extra} id={3} disabled={false}>{4}</Card>
        <Card children="attribute">hello {5}</Card>
        <Card fallback=<span>empty</span> />
      </>
    `,
      { jsx: true, imports: { "@ui": { Card: (props) => props as Data } } }
    )
    expect(program.imports).toEqual([{ module: "@ui", name: "Card" }])
    expect(program.call("View")).toEqual({
      type: null,
      props: {},
      children: [
        { id: 2, children: "spread", enabled: true },
        { id: 3, children: 4, disabled: false },
        { children: ["hello ", 5] },
        { fallback: { type: "span", props: {}, children: ["empty"] } },
      ],
    })
  })

  it("decodes HTML4 and XHTML named references in text and attributes", () => {
    expect(
      view(
        '<div title="&copy; &sup2; &Omega;">&mdash; &bull; &frac12; &euro; &unknownEntity; &alpha; &rarr; &ne;</div>'
      )
    ).toEqual({
      type: "div",
      props: { title: "© ² Ω" },
      children: ["— • ½ € &unknownEntity; α → ≠"],
    })
  })

  it("composes guest and host components through nested member, arrow, and map expressions", () => {
    const program = compile(
      `
      import { Item } from "@ui"
      function Row(props) { return <Item id={props.id} /> }
      const UI = { Panels: { Row } }
      function List(props) { return <ul>{props.items}</ul> }
      export const View = (rows, show) =>
        <List items={rows.map((r) => show && (<UI.Panels.Row id={r.id} />))} />
    `,
      { jsx: true, imports: { "@ui": { Item: (props) => props as Data } } }
    )
    expect(program.call("View", [[{ id: 2 }, { id: 5 }], true])).toEqual({
      type: "ul",
      props: {},
      children: [[{ id: 2 }, { id: 5 }]],
    })
    expect(program.call("View", [[{ id: 2 }], false])).toEqual({
      type: "ul",
      props: {},
      children: [[false]],
    })
  })

  it("keeps comparisons, generics, casts, templates, and JSX in the same source", () => {
    const template = "`value ${<B />}`"
    const program = compile(
      `
      type Fn<T> = <U extends T>(x: U) => U
      type Row = { id: number }
      type Props = { rows: Row[]; fn: <T>(x: T) => T }
      interface Callbacks { callback: <T>(x: T) => T }
      function id<T>(x: T): T { return x }
      function B() { return "B" }
      export function View(a: number, b: number, c: number, d: number) {
        const rows: Array<Row> = [{ id: id<number>(1) }]
        const cb: <T>(x: T) => T = id
        return (
          a < b && c > d ? <B /> : <span>{${template}}{cb(rows[0].id) as number}</span>
        )
      }
    `,
      { jsx: true }
    )
    expect(program.call("View", [1, 2, 4, 3])).toBe("B")
    expect(program.call("View", [1, 2, 3, 4])).toEqual({
      type: "span",
      props: {},
      children: ["value B", 1],
    })
    expect(view("show as boolean ? <span /> : <div />", ["Sam", true])).toEqual(
      {
        type: "span",
        props: {},
        children: [],
      }
    )
    expect(() =>
      compile(
        "function id(x) { return x } export const View = () => id<number>(1)"
      )
    ).toThrow(expect.objectContaining({ code: "UNSUPPORTED_TYPE" }))
  })

  it("recognizes expression starts without treating contextual words as type keywords", () => {
    const program = compile(
      `
      export function View(show, as) {
        if (show) <span />
        if (show) {}
        <div />
        return { as: <span />, comparison: as < 3 }
      }
    `,
      { jsx: true }
    )
    expect(program.call("View", [true, 2])).toEqual({
      as: { type: "span", props: {}, children: [] },
      comparison: true,
    })
  })

  it.each(["<div />", "{ return <div /> }"])(
    "lexes JSX after an arrow return annotation with body %s",
    (body) => {
      const source = `export const View = (data: Props): Foo => ${body}`
      expect(scan(source, resolveLimits(), true).tokens).toContainEqual(
        expect.objectContaining({ kind: "jsxOpen" })
      )
      expect(compile(source, { jsx: true }).call("View", [{}])).toEqual({
        type: "div",
        props: {},
        children: [],
      })
    }
  )

  it.each([
    "(): JSX.Element => <div />",
    "(): { a: number } => (<div />)",
    "(n: number): Array<number> => [n]",
    "async (): Promise<number> => 1",
  ])("accepts the arrow return type in %s", (arrow) => {
    const source = `export function f() { const g = ${arrow}; return 1 }`
    const result = (() => {
      try {
        return compile(source, { jsx: true }).call("f")
      } catch (error) {
        return (error as Ts0Error).code
      }
    })()
    expect(result).toBe(arrow.startsWith("async") ? "DISALLOWED_SYNTAX" : 1)
  })

  it.each([
    "(v: number): (A | B) => (w: number) => v",
    "(): () => void => () => {}",
    "(v: number): A | (B) => (w: number) => v",
    "(): <T>(x: T) => T => (x) => x",
    "(): { f: () => void } | (() => void) => () => {}",
  ])("refuses a function type in the arrow return type %s", (arrow) => {
    for (const jsx of [false, true]) {
      expect(() =>
        compile(`export function f() { const g = ${arrow}; return 1 }`, {
          jsx,
        })
      ).toThrow(expect.objectContaining({ code: "UNSUPPORTED_TYPE" }))
    }
  })

  it("reads case (x): as a case label before JSX", () => {
    expect(
      compile(
        "export function f(x: number) { switch (x) { case (1): return <b>{x}</b> } return null }",
        { jsx: true }
      ).call("f", [1])
    ).toEqual({ type: "b", props: {}, children: [1] })
  })

  it("preserves function-typed return annotations on ordinary and generic functions", () => {
    const source =
      "export function View(data: { n: number }): (x: number) => Array<number> { return () => [1] }"
    expect(compile(source, { jsx: true }).exports).toEqual(["View"])
    const generic = compile(
      `
      function make<T>(data: T): (x: T) => Array<T> {
        return (x) => [data, x]
      }
      export const View = (n) => <div>{make<number>(n)(2)}</div>
    `,
      { jsx: true }
    )
    expect(generic.call("View", [1])).toEqual({
      type: "div",
      props: {},
      children: [[1, 2]],
    })
  })

  it.each([
    "count as number < 5",
    "count satisfies number < 5",
    "count as MyNum < 5",
    "count as MyNum < 5 && a > b",
    "count as MyNum < 5 && a >= b",
    "count as Box<number> < 5",
    "count as Box<number> < b",
    "count as number[] < 5",
    "count as 0 < 5",
  ])("lexes and evaluates a comparison in %s", (expression) => {
    const program = compile(
      `
      type MyNum = number
      type Box<T> = T
      export const View = (count, a, b) => ${expression}
    `,
      { jsx: true }
    )
    expect(program.call("View", [3, 9, 5])).toBe(true)
    expect(program.call("View", [7, 9, 5])).toBe(false)
  })

  it.each(["number", "MyNum", "Box<number>"])(
    "lexes both JSX branches after an assertion and comparison with %s",
    (type) => {
      const program = compile(
        `
        type MyNum = number
        type Box<T> = T
        export const View = (count) => count as ${type} < 5 ? <span /> : <div />
      `,
        { jsx: true }
      )
      expect(program.call("View", [3])).toMatchObject({ type: "span" })
      expect(program.call("View", [7])).toMatchObject({ type: "div" })
    }
  )

  it("keeps ordinary, nested, and function-shaped generic assertions", () => {
    const program = compile(
      `
      export function View() {
        const values = [5] as Array<number>
        const record = { values } satisfies Record<string, Array<number>>
        const first = ((value) => value) as <T>(value: T) => T
        return <span>{first(record.values[0])}</span>
      }
    `,
      { jsx: true }
    )
    expect(program.call("View")).toMatchObject({ type: "span", children: [5] })
  })

  it.each([
    ["export const View = () =>\n  <Card></Text>", "SYNTAX_ERROR", 2, 9],
    ["export const View = () =>\n  <UI.A></UI.B>", "SYNTAX_ERROR", 2, 9],
    ["export const View = () =>\n  <></div>", "SYNTAX_ERROR", 2, 5],
    ["export const View = () =>\n  <div><span></div>", "SYNTAX_ERROR", 2, 14],
    ["export const View = () =>\n  <Card>", "SYNTAX_ERROR", 2, 3],
    ["export const View = () =>\n  <div>x }</div>", "SYNTAX_ERROR", 2, 10],
    ["export const View = () =>\n  <div>x ></div>", "SYNTAX_ERROR", 2, 10],
    ["export const View = () =>\n  <div>{}</div>", "SYNTAX_ERROR", 2, 9],
    ["export const View = () =>\n  <div>{   }</div>", "SYNTAX_ERROR", 2, 12],
    [
      "export const View = () =>\n  <div>{missing}</div>",
      "UNKNOWN_IDENTIFIER",
      2,
      9,
    ],
    [
      'import { Card } from "@ui"\nexport const View = () => <Card />',
      "UNKNOWN_IMPORT",
      1,
      10,
    ],
    ["export function View() { return\n  <div /> }", "ASI_HAZARD", 2, 3],
    ["export const View = () =>\n  <div __proto__ />", "RESERVED_KEY", 2, 8],
  ])(
    "reports an exact source position for %j",
    (source, code, line, column) => {
      expect(() => compile(source, { jsx: true })).toThrow(
        expect.objectContaining({ code, span: { line, column } })
      )
    }
  )

  it("uses the usual depth, lexical, and budget limits", () => {
    expect(() => view("<A>".repeat(50) + "</A>".repeat(50))).toThrow(
      expect.objectContaining({ code: "DEPTH_LIMIT" })
    )
    expect(() =>
      scan("<div />", { ...resolveLimits(), maxTokens: 2 }, true)
    ).toThrow(expect.objectContaining({ code: "TOKEN_LIMIT" }))
    const source =
      'export function View() { return <div title="large">hello</div> }'
    const fuel = compile(source, { jsx: true, limits: { maxFuel: 1 } })
    expect(() => fuel.call("View")).toThrow(
      expect.objectContaining({ code: "FUEL_EXCEEDED" })
    )
    const memory = compile(source, { jsx: true, limits: { maxMemory: 1 } })
    expect(() => memory.call("View")).toThrow(
      expect.objectContaining({ code: "MEMORY_LIMIT" })
    )
    for (const body of ["<div>\u202e</div>", '<div title="\u202e" />']) {
      expect(() => view(body)).toThrow(
        expect.objectContaining({ code: "TROJAN_SOURCE" })
      )
    }
  })

  it("refuses closures in intrinsic output and component import arguments", () => {
    expect(() => view("<div onClick={() => 1} />")).toThrow(
      expect.objectContaining({ code: "UNSAFE_DATA" })
    )
    const host = compile(
      'import { Card } from "@ui"\nexport const View = () => <Card onClick={() => 1} />',
      {
        jsx: true,
        imports: {
          "@ui": {
            Card: () => {
              throw new Error("never called")
            },
          },
        },
      }
    )
    expect(() => host.call("View")).toThrow(
      expect.objectContaining({ code: "UNSAFE_DATA" })
    )
  })
})

describe("repair messages", () => {
  it.each([
    [
      "[object Object]function View() { return 1 }",
      'Unexpected "[object" at the top level; only imports, functions, constants and types are allowed at the top level.',
    ],
    [
      "export function f(o) { o.a = 2; return o }",
      "Properties cannot be assigned; values are immutable. Build a new record: { ...o, a: value }.",
    ],
    [
      "export function f(a) { a[0] = 2; return a }",
      "Properties cannot be assigned; values are immutable. Build a new record: { ...o, a: value }.",
    ],
    [
      'import * as ui from "ui"\nexport const f = () => 1',
      'Namespace imports (import * as) are not supported; use import { name } from "module".',
    ],
    [
      "export default function View() { return 1 }",
      "Default exports are not supported; use export function name(...).",
    ],
    [
      "export const f = (s) => s.split(/a/)",
      "Regular expressions are not supported; use split, includes or startsWith.",
    ],
    [
      'export const f = (o) => "a" in o',
      'The "in" operator is not supported; use Object.hasOwn(o, key).',
    ],
    [
      "export const f = (x) => -x ** 2",
      "Wrap a unary expression before ** in parentheses, as in (-x) ** 2.",
    ],
    [
      "export const View = () => <p>a > b</p>",
      'Escape this character in JSX text: write {">"}.',
    ],
    [
      "export const View = () => <React.Fragment>a</React.Fragment>",
      "Unknown component <React.Fragment>. Write a fragment as <>...</>.",
    ],
  ])("names the repair: %s", (source, message) => {
    expect(() => compile(source, { jsx: true })).toThrow(
      expect.objectContaining({ message })
    )
  })
})
