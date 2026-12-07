import { describe, expect, it } from "vitest"
import type { ParsedModule } from "../src/ast.js"
import { resolveLimits } from "../src/errors.js"
import { compile } from "../src/index.js"
import { parse } from "../src/parse.js"
import { scan } from "../src/scan.js"
import { compilePreview, declarationPrefixLength } from "../src/source.js"

const prefix = (source: string, jsx = true) =>
  declarationPrefixLength(source, { jsx })

const items = (source: string, jsx = true) =>
  parse(source, scan(source, resolveLimits(), jsx), resolveLimits(), jsx)

const KEYS = ["imports", "consts", "functions", "exportAliases"] as const

/** Every item list of `cut` is the start of the same list in `full`. */
function expectLeading(cut: ParsedModule, full: ParsedModule): void {
  for (const key of KEYS) {
    expect(full[key].slice(0, cut[key].length)).toEqual(cut[key])
  }
}

const corpus: readonly string[] = [
  // JSX text, attributes, nested elements and a component declared later.
  `import { Card, Grid } from "@ui"

type Row = { name: string; value: number }

export const View = (d: { rows: Row[] }) =>
  <Grid>
    a / b {d.rows.map((row) => <Item row={row} />)}
    <Total rows={d.rows} />
  </Grid>

function Item({ row }: { row: Row }) {
  return <Card title={row.name}>{row.value > 0 ? "up" : "down"}</Card>
}

function Total({ rows }) {
  return <Card>{\`Sum: \${rows.length}\`}</Card>
}
`,
  // ASI continuations: a binary operator or a member on the next line.
  "export const f = () => 1\n!== 2\nconst g = { a: 1 }\n.a\nconst h = 1\n+ 2\n",
  "export const f = () => 1\nconst ok = !f()\n",
  // `as T<` decided by what follows the `<`.
  "type T<X> = X\nconst A = 2;export const f = () => 1 as T<A>\nconst n = f() < A\nconst m = 1 as T<number>\n",
  // An export list, then a declaration whose first word starts like `from`.
  "function a() { return 1 }\nexport { a }\nconst fromage = 1\nexport { fromage as f }\n",
  // Templates, comments and division that could read as a regex.
  "const t = `a${1}b${`c${2}`}`\n// a line comment\nconst half = 4 / 2 /* inline */ / 1\n/* a block\n   comment */\nconst q = half /2/ 1\n",
  // Several declarations on one line.
  "const a = 1; const b = 2; export const c = a + b;const d = c\n",
]

describe("declarationPrefixLength", () => {
  it("only grows, and its cut parses to the leading items of every longer source", () => {
    for (const program of corpus) {
      const full = items(program)
      let previous = 0
      const cuts = new Set<number>()
      for (let end = 0; end <= program.length; end++) {
        const length = prefix(program.slice(0, end))
        expect(length).toBeGreaterThanOrEqual(previous)
        expect(length).toBeLessThanOrEqual(end)
        previous = length
        cuts.add(length)
      }
      expect(cuts.size).toBeGreaterThan(1)
      for (const length of cuts) {
        expectLeading(items(program.slice(0, length)), full)
      }
    }
  })

  it("defers an item until the text after it is decided", () => {
    // `!` could still become `!==`.
    expect(prefix("export const f=()=>1\n!")).toBe(0)
    expect(prefix("export const f=()=>1\n!==2")).toBe(0)
    const source = "export const f=()=>1\n!==2\nconst later"
    const length = prefix(source)
    expect(length).toBe(source.indexOf("\nconst later"))
    expect(compile(source.slice(0, length)).call("f")).toBe(true)
    // `<` could still open type arguments.
    const cast = "const A=2;export const f=()=>1 as T<A\nextends\n"
    expect(prefix(cast)).toBe(10)
    const typed = cast + "B ? C : D>\nconst later"
    expect(prefix(typed)).toBe(typed.indexOf("\nconst later"))
    expect(compile(typed.slice(0, prefix(typed))).call("f")).toBe(1)
    // `f` could still become `from`.
    const list = "function a(){}\nexport {a}\nf"
    expect(prefix(list)).toBe(14)
    const more = list + "unction b(){}\n"
    expect(prefix(more)).toBe(more.length - 1)
    expect(() => prefix(list + "rom 'm'\n")).toThrow(
      expect.objectContaining({ code: "DISALLOWED_SYNTAX" })
    )
  })

  it("throws every error that more text cannot fix, as compile does", () => {
    const deep = "const a=1; const b=" + "(".repeat(180) + "1"
    const cases = [
      "const a=1\nconst b=2" + String.fromCharCode(0x202e),
      // The token after the last `)` decides whether it closes arrow parameters.
      deep + ")".repeat(180) + ";",
      "const a = 1\nwhile (a) {}\nconst b = 2\n",
      "const a = 1\nconst b = 2 ^ 3\nconst c = 3\n",
    ]
    for (const source of cases) {
      let expected: unknown
      try {
        compile(source)
      } catch (error) {
        expected = error
      }
      expect(() => prefix(source)).toThrow(
        expect.objectContaining({ code: (expected as { code: string }).code })
      )
    }
    // A limit is reported as soon as the parser reaches it, even before
    // compile, which first reports the unclosed bracket.
    expect(() => prefix("const a=1; const b=" + "[".repeat(180))).toThrow(
      expect.objectContaining({ code: "DEPTH_LIMIT" })
    )
    // An unclosed `(` could still be arrow parameters, so the parser cannot
    // reach the nesting inside it yet.
    expect(prefix(deep)).toBe(10)
    expect(() => prefix(1 as unknown as string)).toThrow(
      expect.objectContaining({ code: "INVALID_INPUT" })
    )
    expect(() =>
      declarationPrefixLength("const a = 1", { limits: { maxSourceLength: 4 } })
    ).toThrow(expect.objectContaining({ code: "SOURCE_LIMIT" }))
    // Settled tokens decide these policy errors.
    expect(() => prefix("const __proto__=")).toThrow(
      expect.objectContaining({ code: "RESERVED_KEY" })
    )
    expect(() => prefix("export * ")).toThrow(
      expect.objectContaining({ code: "DISALLOWED_SYNTAX" })
    )
    // A final `*` could still become `**` or `*=`.
    expect(prefix("export *")).toBe(0)
  })

  it("defers errors raised while a lookahead is unresolved", () => {
    // The provisional type is scanned as JSX until the `<` is decided.
    const typed = "export const View=()=>1 as T<[<B>()=>"
    expect(prefix(typed)).toBe(0)
    const done = typed + "B]>;\nconst later = 0"
    expect(compile(done, { jsx: true }).call("View")).toBe(1)
    expect(prefix(done)).toBe(done.indexOf("\nconst later"))
    // Each provisional `T<` counts toward the depth limit.
    const deep = "export const f=()=>0 as T<" + "T<".repeat(46) + "A"
    expect(prefix(deep)).toBe(0)
    const closed = deep + ">".repeat(47) + ";\nconst later = 0"
    expect(compile(closed, { jsx: true }).call("f")).toBe(0)
    expect(prefix(closed)).toBe(closed.indexOf("\nconst later"))
  })

  it("decides later tokens from the whole source", () => {
    // The `as T<` lookahead window of `a` reaches into `b`.
    const a = "const n=1 as T<" + " ".repeat(3500) + "1"
    const b = "\nexport const View=()=>2 as X<" + " ".repeat(1000) + "1>0;"
    expect(compile(a + b, { jsx: true }).call("View")).toBe(false)
    expect(prefix(a + b + "  ")).toBe((a + b).length)
    expect(() => prefix(b + "  ")).toThrow(
      expect.objectContaining({ code: "SYNTAX_ERROR" })
    )
  })

  it("measures syntax only, leaving binding and runtime errors to compile", () => {
    expect(prefix("const a=1;const a=2;   ")).toBe(20)
    expect(
      declarationPrefixLength("const a=[1];  ", { limits: { maxMemory: 1 } })
    ).toBe(12)
  })
})

describe("compilePreview", () => {
  const options = { jsx: true, jsxFallback: "Pending" } as const

  it("renders an unresolved component tag as an empty fallback element", () => {
    const program = compilePreview(
      "export const View = (d) => <Card><Missing a={d.no.such} /><UI.Part>{d.x}</UI.Part></Card>",
      {
        ...options,
        imports: { ui: { Card: "Card" } },
        implicitImports: { ui: ["Card"] },
      }
    )
    expect(program.call("View", [{}])).toEqual({
      type: "Card",
      props: {},
      children: [
        { type: "Pending", props: {}, children: [] },
        { type: "Pending", props: {}, children: [] },
      ],
    })
  })

  it("leaves declared names and ordinary references unchanged", () => {
    expect(
      compilePreview(
        "const Box = () => 1\nexport const View = () => <Box />",
        options
      ).call("View")
    ).toBe(1)
    expect(() =>
      compilePreview("export const View = () => Missing()", options)
    ).toThrow(
      expect.objectContaining({
        code: "UNKNOWN_IDENTIFIER",
        message: 'Unknown identifier "Missing".',
      })
    )
    expect(() =>
      compilePreview("export const View = () => <b>{Missing}</b>", options)
    ).toThrow(expect.objectContaining({ code: "UNKNOWN_IDENTIFIER" }))
  })

  it("validates jsxFallback, which compile does not accept", () => {
    expect(() =>
      compilePreview("export const a = 1", {
        jsx: true,
        jsxFallback: 1,
      } as never)
    ).toThrow(expect.objectContaining({ code: "INVALID_INPUT" }))
    expect(() =>
      compilePreview("export const a = 1", { jsxFallback: "Pending" })
    ).toThrow(expect.objectContaining({ code: "INVALID_INPUT" }))
    expect(() => compile("export const a = 1", options as never)).toThrow(
      expect.objectContaining({ code: "INVALID_LIMIT" })
    )
  })
})
