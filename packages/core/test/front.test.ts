import ts from "typescript"
import { describe, expect, it } from "vitest"
import type {
  BoundExpr,
  BoundModule,
  ParsedModule,
  ParsedParam,
} from "../src/ast.js"
import { bind } from "../src/bind.js"
import { MAX_SLOTS, resolveLimits, Ts0Error } from "../src/errors.js"
import type { Ts0ErrorCode } from "../src/errors.js"
import { parse } from "../src/parse.js"
import { scan } from "../src/scan.js"

const limits = resolveLimits()

// The package lib is ES2022-only; reach the host timer without Node/DOM types.
const { performance } = globalThis as unknown as {
  performance: { now(): number }
}

type Granted = Record<string, readonly string[]>

function grantMap(granted: Granted): Map<string, Set<string>> {
  return new Map(
    Object.entries(granted).map(([m, names]) => [m, new Set(names)])
  )
}

function parseSrc(src: string): ParsedModule {
  return parse(src, scan(src, limits), limits)
}

function front(src: string, granted: Granted = {}): BoundModule {
  return bind(src, parseSrc(src), grantMap(granted))
}

function errorOf(fn: () => unknown): Ts0Error {
  try {
    fn()
  } catch (e) {
    if (e instanceof Ts0Error) {
      return e
    }
    throw e
  }
  throw new Error("expected a Ts0Error")
}

function codeOf(src: string, granted: Granted = {}): Ts0ErrorCode | "OK" {
  try {
    front(src, granted)
    return "OK"
  } catch (e) {
    if (e instanceof Ts0Error) {
      return e.code
    }
    throw e
  }
}

/** Compares AST structure independently of source offsets and parser depth. */
function stripMetadata(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripMetadata)
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) {
      if (k !== "offset" && k !== "depth") {
        out[k] = stripMetadata(v)
      }
    }
    return out
  }
  return value
}

/** Wraps a body in an exported function. */
function fn(body: string): string {
  return `export function f(a: any, b: any) {\n${body}\n}`
}

function firstReturn(mod: BoundModule): BoundExpr {
  const stmt = mod.functions[0]!.body.find((s) => s.kind === "return")
  if (stmt === undefined || stmt.kind !== "return" || !stmt.value) {
    throw new Error("no return")
  }
  return stmt.value
}

// ---------------------------------------------------------------------------
// scan
// ---------------------------------------------------------------------------

describe("scan", () => {
  it("tokenizes punctuators, numbers and strings with values", () => {
    const tokens = scan(
      `a?.b ?? 0x1F + 1_000 + .5e1 + 'x\\n\\u{41}\\x42'`,
      limits
    )
    expect(tokens.map((t) => t.kind)).toEqual([
      "ident",
      "?.",
      "ident",
      "??",
      "num",
      "+",
      "num",
      "+",
      "num",
      "+",
      "str",
      "eof",
    ])
    expect(tokens[4]!.value).toBe(31)
    expect(tokens[6]!.value).toBe(1000)
    expect(tokens[8]!.value).toBe(5)
    expect(tokens[10]!.value).toBe("x\nAB")
  })

  it("treats `?.` followed by a digit as a conditional", () => {
    const kinds = scan("a?.5:1", limits).map((t) => t.kind)
    expect(kinds).toEqual(["ident", "?", "num", ":", "num", "eof"])
  })

  it("tracks newlineBefore across whitespace and comments", () => {
    const src = "a // c\nb /* x\n */ c /* y */ d e"
    const nl = scan(src, limits).map((t) => t.newlineBefore)
    expect(nl).toEqual([false, true, true, false, true, false])
  })

  it("links each opening parenthesis to its own closing token", () => {
    const tokens = scan("f((a), [b], {c})", limits)
    expect(tokens[1]!.close).toBe(tokens.length - 2)
    expect(tokens[2]!.close).toBe(4)
    expect(tokens.filter((t) => t.close !== undefined)).toHaveLength(2)
  })

  it("keeps precise offsets across adjacent operators and compound assignments", () => {
    const source = "a+=b**2; c??=a!==b&&d; e**=3"
    const tokens = scan(source, limits)
    const parts = tokens.slice(0, -1).map((t) => source.slice(t.start, t.end))
    expect(parts).toEqual(
      "a += b ** 2 ; c ??= a !== b && d ; e **= 3".split(" ")
    )
    expect(tokens.filter((t) => t.kind === "op=").map((t) => t.value)).toEqual([
      "+",
      "??",
      "**",
    ])
  })

  it("scans nested template literals with braces in substitutions", () => {
    const tokens = scan("`a${ {x: `b${c}d`}.x }e`", limits)
    expect(tokens.map((t) => t.kind)).toEqual([
      "tplHead",
      "{",
      "ident",
      ":",
      "tplHead",
      "ident",
      "tplTail",
      "}",
      ".",
      "ident",
      "tplTail",
      "eof",
    ])
    expect(tokens[0]!.value).toBe("a")
    expect(tokens[6]!.value).toBe("d")
  })

  it("normalizes CRLF in templates", () => {
    expect(scan("`a\r\nb`", limits)[0]!.value).toBe("a\nb")
  })

  it.each([
    ["source limit", "x".repeat(70_000), "SOURCE_LIMIT"],
    ["trojan RLO", "const a = 1 // ‮", "TROJAN_SOURCE"],
    ["trojan isolate in string", '"⁦"', "TROJAN_SOURCE"],
    ["trojan LRM", "a‎", "TROJAN_SOURCE"],
    [
      "Unicode line separator in line comment",
      "// note\u2028",
      "TROJAN_SOURCE",
    ],
    [
      "Unicode paragraph separator in line comment",
      "// note\u2029",
      "TROJAN_SOURCE",
    ],
    ["unicode escape ident", "\\u0061", "DISALLOWED_SYNTAX"],
    ["escape inside ident", "ab\\u0061", "DISALLOWED_SYNTAX"],
    ["non-ascii ident", "café", "DISALLOWED_SYNTAX"],
    ["unterminated block comment", "a /* b", "SYNTAX_ERROR"],
    ["unterminated string", "'abc", "SYNTAX_ERROR"],
    ["raw newline in string", "'a\nb'", "SYNTAX_ERROR"],
    ["unterminated template", "`abc${x}", "SYNTAX_ERROR"],
    ["bigint", "1n", "DISALLOWED_SYNTAX"],
    ["legacy octal", "017", "SYNTAX_ERROR"],
    ["octal escape", "'\\1'", "SYNTAX_ERROR"],
    ["bad separator", "1__0", "SYNTAX_ERROR"],
    ["trailing separator", "10_", "SYNTAX_ERROR"],
    ["ident after number", "3in", "SYNTAX_ERROR"],
    ["bad hex", "0xg", "SYNTAX_ERROR"],
    ["unmatched close paren", "a)", "SYNTAX_ERROR"],
    ["unclosed paren", "(a", "SYNTAX_ERROR"],
    ["crossed brackets", "( [ ) ]", "SYNTAX_ERROR"],
    ["paren crossing template", "`${(}`", "SYNTAX_ERROR"],
    ["regex", "x = /ab+c/", "DISALLOWED_SYNTAX"],
    ["bitwise assign", "a &= 1", "DISALLOWED_SYNTAX"],
    ["bitwise xor", "a ^ b", "DISALLOWED_SYNTAX"],
    ["private name", "#x", "DISALLOWED_SYNTAX"],
    ["decorator", "@x", "DISALLOWED_SYNTAX"],
  ] as const)("refuses %s", (_name, src, code) => {
    expect(errorOf(() => scan(src, limits)).code).toBe(code)
  })

  it("enforces the token limit", () => {
    const small = resolveLimits({ maxSourceLength: 200 })
    expect(small.maxTokens).toBe(400)
    const tight = { ...small, maxTokens: 10 }
    expect(errorOf(() => scan("a b c d e f g h i j k l", tight)).code).toBe(
      "TOKEN_LIMIT"
    )
  })

  it("reports accurate spans", () => {
    const err = errorOf(() => scan("const a = 1\nconst b = 'x", limits))
    expect(err.span).toEqual({ line: 2, column: 11 })
  })

  it("treats / as division after keyword-named members and contextual `of` while still refusing regex literals", () => {
    const validDivisions = [
      "export function f(r: { return: number }) { return r.return / 2 }",
      "export function f(r: { return: number } | undefined) { return r?.return / 2 }",
      "export function f(r: { typeof: number; in: number; of: number }) { return r.typeof / 2 + r.in / 2 + r.of / 2 }",
      "export function f(of: number) { return of / 2 }",
      "export function f(of: number) { for (const x of [of / 2]) { return x } }",
      "export function f(of: number) { for (const x of (of / 2)) { return x } }",
    ]
    for (const src of validDivisions) {
      expect(scan(src, limits).some((t) => t.kind === "/")).toBe(true)
      expect(codeOf(src)).toBe("OK")
    }

    const regexLiterals = [
      "export function f() { return /ab+c/ }",
      "export function f() { return typeof /ab+c/ }",
      "export function f() { for (const x of /ab+c/) {} }",
      "export function f() { for (const of of /ab+c/) {} }",
      "export function f() { for (const [a] of /ab+c/) {} }",
      "export function f() { for (const { a } of /ab+c/) {} }",
    ]
    for (const src of regexLiterals) {
      expect(errorOf(() => scan(src, limits)).code).toBe("DISALLOWED_SYNTAX")
    }
  })
})

// ---------------------------------------------------------------------------
// parse
// ---------------------------------------------------------------------------

describe("parse", () => {
  it("parses a module with imports, consts, functions and aliases", () => {
    const mod = parseSrc(`
      import { a, b as c } from "host"
      import type { T } from "types"
      import type Default, { Named as Alias } from "types"
      import { type U, d } from "host"
      const K = 1, L = "x"
      type Props = { label: string; count?: number }
      interface Item<T> extends Base { id: T }
      function helper(x: number): number { return x }
      export function main(p: Props): string { return p.label }
      export { helper, helper as alias }
    `)
    expect(
      mod.imports.map((i) => i.specifiers.map((s) => [s.imported, s.local]))
    ).toEqual([
      [
        ["a", "a"],
        ["b", "c"],
      ],
      [["d", "d"]],
    ])
    expect(mod.consts.length).toBe(2)
    expect(mod.functions.map((f) => [f.name, f.exported])).toEqual([
      ["helper", false],
      ["main", true],
    ])
    expect(mod.exportAliases.map((a) => [a.local, a.exported])).toEqual([
      ["helper", "helper"],
      ["helper", "alias"],
    ])
  })

  it("parses and binds direct export const arrow functions", () => {
    const mod = front(`
      export const add = (a: number, b: number) => a + b
      export const inc = (x: number) => x + 1, dbl = (x: number) => x * 2
    `)
    expect(mod.exports).toEqual(["add", "dbl", "inc"])
  })

  it("treats `type` as an identifier when no alias name follows on the same line", () => {
    const mod = parseSrc(fn("let type = 1\ntype = 2\nreturn type"))
    expect(mod.functions[0]!.body.map((s) => s.kind)).toEqual([
      "decl",
      "assign",
      "return",
    ])
    expect(codeOf(fn("let type = 1\ntype\nX = 2"))).toBe("UNKNOWN_IDENTIFIER")
  })

  it("requires interface names on the same line", () => {
    expect(errorOf(() => parseSrc("interface\nFoo {}")).code).toBe(
      "SYNTAX_ERROR"
    )
  })

  it("flattens optional chains into one node", () => {
    const mod = parseSrc(fn("return a.b?.c[b]?.[0]?.(1).d"))
    const ret = mod.functions[0]!.body[0]!
    expect(ret.kind).toBe("return")
    if (ret.kind !== "return" || ret.value?.kind !== "chain") {
      throw new Error("expected chain")
    }
    expect(ret.value.base).toMatchObject({ kind: "ident", name: "a" })
    expect(
      ret.value.links.map((l) => `${l.kind}${l.optional ? "?" : ""}`)
    ).toEqual(["member", "member?", "index", "index?", "call?", "member"])
  })

  it("keeps parenthesized chains as separate short-circuit boundaries", () => {
    const mod = parseSrc(fn("return (a?.b).c"))
    const ret = mod.functions[0]!.body[0]!
    if (ret.kind !== "return" || ret.value?.kind !== "chain") {
      throw new Error("expected chain")
    }
    expect(ret.value.base.kind).toBe("chain")
    expect(ret.value.links.length).toBe(1)
  })

  it("parses destructuring with computed keys, defaults and rest", () => {
    const mod = parseSrc(
      fn(
        "const { x, y: z = 1, [b]: w, ...rest } = a\nconst [p, , q = 2, ...more] = b\nreturn 0"
      )
    )
    const [obj, arr] = mod.functions[0]!.body
    expect(stripMetadata(obj)).toMatchObject({
      kind: "decl",
      param: {
        kind: "obj",
        props: [
          { key: "x", computed: false, param: { kind: "id", name: "x" } },
          {
            key: "y",
            param: {
              kind: "id",
              name: "z",
              default: { kind: "lit", value: 1 },
            },
          },
          { computed: true, key: { kind: "ident", name: "b" } },
        ],
        rest: { name: "rest" },
      },
    })
    expect(stripMetadata(arr)).toMatchObject({
      param: {
        kind: "arr",
        elems: [{ name: "p" }, null, { name: "q" }],
        rest: { name: "more" },
      },
    })
  })

  it("parses object literals with shorthand, computed keys and spread", () => {
    const mod = parseSrc(
      fn("return { a, 'k': 1, 2: b, [a]: b, ...b, undefined }")
    )
    const ret = mod.functions[0]!.body[0]!
    if (ret.kind !== "return" || ret.value?.kind !== "object") {
      throw new Error("expected object")
    }
    expect(
      ret.value.props.map((p) =>
        p.kind === "spread" ? "..." : typeof p.key === "string" ? p.key : "[]"
      )
    ).toEqual(["a", "k", "2", "[]", "...", "undefined"])
  })

  it("parses templates, ternaries, logical and arrow expressions", () => {
    const mod = parseSrc(
      fn(
        "const g = (x: number, y = 1) => x + y\nconst h = x => ({ x })\nreturn `${a ? g(1) : h(2)}!` ?? (a || b)"
      )
    )
    expect(mod.functions[0]!.body.map((s) => s.kind)).toEqual([
      "decl",
      "decl",
      "return",
    ])
  })

  it("builds left-deep binary trees with correct precedence", () => {
    const mod = parseSrc(fn("return a + b * 2 - 1 === 3 && !b"))
    const ret = mod.functions[0]!.body[0]!
    expect(stripMetadata(ret)).toEqual({
      kind: "return",
      value: {
        kind: "logical",
        op: "&&",
        left: {
          kind: "binary",
          op: "===",
          left: {
            kind: "binary",
            op: "-",
            left: {
              kind: "binary",
              op: "+",
              left: { kind: "ident", name: "a" },
              right: {
                kind: "binary",
                op: "*",
                left: { kind: "ident", name: "b" },
                right: { kind: "lit", value: 2 },
              },
            },
            right: { kind: "lit", value: 1 },
          },
          right: { kind: "lit", value: 3 },
        },
        right: { kind: "unary", op: "!", arg: { kind: "ident", name: "b" } },
      },
    })
  })

  it("supports if/else, switch, for...of, break and continue", () => {
    const mod = parseSrc(
      fn(`
        let n = 0
        for (const x of a) {
          if (x) { continue } else if (b) { break }
          switch (x) {
            case 1:
            case (2): n = n + 1; break
            default: n = 0
          }
        }
        return n`)
    )
    expect(mod.functions[0]!.body.map((s) => s.kind)).toEqual([
      "decl",
      "forOf",
      "return",
    ])
  })

  it.each([
    ["do-while", fn("do {} while (a)"), "DISALLOWED_SYNTAX"],
    ["for without let", fn("for (x of a) {}"), "DISALLOWED_SYNTAX"],
    ["for-in", fn("for (const k in a) {}"), "DISALLOWED_SYNTAX"],
    ["try", fn("try {} catch (e) {}"), "DISALLOWED_SYNTAX"],
    ["throw", fn("throw new Error('x')"), "DISALLOWED_SYNTAX"],
    ["label", fn("outer: for (const x of a) {}"), "DISALLOWED_SYNTAX"],
    ["++ in an expression", fn("let i = 0\nreturn i++"), "DISALLOWED_SYNTAX"],
    [
      "prefix -- in an expression",
      fn("let i = 0\nreturn --i"),
      "DISALLOWED_SYNTAX",
    ],
    ["compound member assign", fn("a.b += 1"), "DISALLOWED_SYNTAX"],
    [
      "compound assign in an expression",
      fn("let i = 0\nreturn (i += 1)"),
      "DISALLOWED_SYNTAX",
    ],
    ["unary base of **", fn("return -a ** 2"), "SYNTAX_ERROR"],
    ["member assign", fn("a.b = 1"), "DISALLOWED_SYNTAX"],
    ["comma", fn("return (a, b)"), "DISALLOWED_SYNTAX"],
    ["this", fn("return this"), "DISALLOWED_SYNTAX"],
    ["new", fn("return new Date()"), "DISALLOWED_SYNTAX"],
    ["delete", fn("delete a.b"), "DISALLOWED_SYNTAX"],
    ["in", fn("return 'x' in a"), "DISALLOWED_SYNTAX"],
    ["instanceof", fn("return a instanceof b"), "DISALLOWED_SYNTAX"],
    ["void", fn("return void 0"), "DISALLOWED_SYNTAX"],
    ["await", fn("return await a"), "DISALLOWED_SYNTAX"],
    ["function expr", fn("return function () {}"), "DISALLOWED_SYNTAX"],
    ["nested function decl", fn("function g() {}"), "DISALLOWED_SYNTAX"],
    [
      "method shorthand",
      fn("return { m() { return 1 } }"),
      "DISALLOWED_SYNTAX",
    ],
    ["getter", fn("return { get x() { return 1 } }"), "DISALLOWED_SYNTAX"],
    ["array hole", fn("return [1, , 2]"), "DISALLOWED_SYNTAX"],
    ["bitwise or", fn("return a | b"), "DISALLOWED_SYNTAX"],
    ["shift", fn("return a >> 1"), "DISALLOWED_SYNTAX"],
    ["tagged template", fn("return a`x`"), "DISALLOWED_SYNTAX"],
    ["dynamic import", fn("return import('x')"), "DISALLOWED_SYNTAX"],
    ["__proto__ member", fn("return a.__proto__"), "RESERVED_KEY"],
    ["__proto__ key", fn("return { __proto__: 1 }"), "RESERVED_KEY"],
    ["__proto__ string key", fn("return { '__proto__': 1 }"), "RESERVED_KEY"],
    ["__proto__ ident", fn("return __proto__"), "RESERVED_KEY"],
    [
      "rest params",
      "export function f(...xs) { return 0 }",
      "DISALLOWED_SYNTAX",
    ],
    ["async fn", "export async function f() {}", "DISALLOWED_SYNTAX"],
    ["async arrow", fn("const g = async () => 1"), "DISALLOWED_SYNTAX"],
    ["generator", "export function* f() {}", "DISALLOWED_SYNTAX"],
    [
      "export const destructured",
      "export const { a } = { a: 1 }",
      "DISALLOWED_SYNTAX",
    ],
    ["export let", "export let x = 1", "DISALLOWED_SYNTAX"],
    ["export var", "export var x = 1", "DISALLOWED_SYNTAX"],
    ["export default", "export default function f() {}", "DISALLOWED_SYNTAX"],
    ["export *", 'export * from "x"', "DISALLOWED_SYNTAX"],
    ["re-export", 'export { a } from "x"', "DISALLOWED_SYNTAX"],
    ["default import", 'import x from "m"', "DISALLOWED_SYNTAX"],
    [
      "parenthesized type import list",
      'import type T, (U) from "m"',
      "SYNTAX_ERROR",
    ],
    [
      "bracketed type import list",
      'import type T, [U] from "m"',
      "SYNTAX_ERROR",
    ],
    ["namespace import", 'import * as m from "m"', "DISALLOWED_SYNTAX"],
    ["side-effect import", 'import "m"', "DISALLOWED_SYNTAX"],
    ["top-level let", "let x = 1", "DISALLOWED_SYNTAX"],
    ["var", "var x = 1", "DISALLOWED_SYNTAX"],
    ["class", "class A {}", "DISALLOWED_SYNTAX"],
    ["top-level expression", "foo()", "DISALLOWED_SYNTAX"],
    ["enum", "enum E { A }", "UNSUPPORTED_TYPE"],
    [
      "function type in an arrow return type",
      fn("const g = (x: number): (() => number) => () => x"),
      "UNSUPPORTED_TYPE",
    ],
    ["generic arrow", fn("const g = <T,>(x: T) => x"), "UNSUPPORTED_TYPE"],
    [
      "call type args",
      fn("return a.reduce<number>((s, x) => s + x, 0)"),
      "UNSUPPORTED_TYPE",
    ],
    [
      "call type args nested",
      fn("return foo<Array<number>>(a)"),
      "UNSUPPORTED_TYPE",
    ],
    [
      "overload",
      "export function f(a: string): string\nexport function f(a: any) { return a }",
      "UNSUPPORTED_TYPE",
    ],
    ["template literal type", "type T = `a${string}`", "UNSUPPORTED_TYPE"],
    ["const without init", fn("const x"), "SYNTAX_ERROR"],
    ["mixed ??", fn("return a ?? b || 1"), "SYNTAX_ERROR"],
    ["unexpected eof", fn("return a +"), "SYNTAX_ERROR"],
    [
      "missing semicolon same line",
      fn("const x = 1 const y = 2"),
      "SYNTAX_ERROR",
    ],
    ["rebinding undefined", fn("const undefined = 1"), "DISALLOWED_SYNTAX"],
    ["rebinding eval", fn("const eval = 1"), "DISALLOWED_SYNTAX"],
  ] as const)("refuses %s", (_name, src, code) => {
    expect(errorOf(() => parseSrc(src)).code).toBe(code)
  })

  it("allows `a < b` comparisons that are not call type arguments", () => {
    expect(codeOf(fn("return a < b && b > (a)"))).toBe("OK")
    expect(codeOf(fn("return a<b"))).toBe("OK")
    expect(codeOf(fn("return a ? (b) : a"))).toBe("OK")
  })

  it("enforces the AST depth limit on nesting and left-deep chains", () => {
    const nested = `${"(".repeat(200)}1${")".repeat(200)}`
    expect(errorOf(() => parseSrc(fn(`return ${nested}`))).code).toBe(
      "DEPTH_LIMIT"
    )
    const longSum = Array.from({ length: 200 }, (_, i) => `a${i}`).join(" + ")
    expect(errorOf(() => parseSrc(fn(`return ${longSum}`))).code).toBe(
      "DEPTH_LIMIT"
    )
    const bangs = `${"!".repeat(500)}a`
    expect(errorOf(() => parseSrc(fn(`return ${bangs}`))).code).toBe(
      "DEPTH_LIMIT"
    )
    const elifs = Array.from({ length: 80 }, () => "if (a) {} else ").join("")
    expect(errorOf(() => parseSrc(fn(`${elifs}{}`))).code).toBe("DEPTH_LIMIT")
  })

  it("enforces the node limit", () => {
    const tight = { ...limits, maxNodes: 20 }
    const src = fn("return [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]")
    expect(errorOf(() => parse(src, scan(src, tight), tight)).code).toBe(
      "SOURCE_LIMIT"
    )
  })
})

// ---------------------------------------------------------------------------
// ASI
// ---------------------------------------------------------------------------

describe("ASI", () => {
  it("allows a newline after ?. before an index or call", () => {
    expect(codeOf(fn("return a?.\n[0]?.\n(1)"))).toBe("OK")
  })

  it("accepts newline-terminated statements without semicolons", () => {
    expect(codeOf(fn("const x = 1\nlet y = x\ny = y + 1\nreturn y"))).toBe("OK")
  })

  it.each([
    ["line starting with (", fn("const x = b\n(a)"), "ASI_HAZARD"],
    ["line starting with [", fn("const x = b\n[1, 2]"), "ASI_HAZARD"],
    ["line starting with template", fn("const x = b\n`t`"), "ASI_HAZARD"],
    ["after let without init", fn("let x\n(a)"), "ASI_HAZARD"],
    ["return then newline expression", fn("return\na"), "ASI_HAZARD"],
  ] as const)("refuses %s", (_name, src, code) => {
    expect(errorOf(() => parseSrc(src)).code).toBe(code)
  })

  it("allows bare return before a closing brace", () => {
    expect(codeOf(fn("if (a) { return\n}\nreturn 1"))).toBe("OK")
  })

  it("requires as/satisfies/! on the same line", () => {
    expect(codeOf(fn("const x = a as number\nreturn x"))).toBe("OK")
    expect(errorOf(() => parseSrc(fn("const x = a\nas number"))).code).toBe(
      "SYNTAX_ERROR"
    )
    expect(codeOf(fn("const x = a!\n!b\nreturn x"))).toBe("OK")
  })
})

// ---------------------------------------------------------------------------
// TypeScript erasure parity
// ---------------------------------------------------------------------------

describe("TypeScript erasure parity with ts.transpileModule", () => {
  const cases: Record<string, string> = {
    annotations: `
      type Rating = 1 | 2 | 3 | 4 | 5
      interface Item<T = unknown> extends Base<T> { readonly id: string; tags?: T[]; [k: string]: unknown }
      type Fn<A extends unknown[] = []> = (...args: A) => void
      type Mapped<T> = { readonly [K in keyof T]?: T[K] extends Function ? never : T[K] }
      type Cond<T> = T extends string ? "s" : T extends number ? "n" : never
      const LIMIT: number = 10
      const TAGS: readonly string[] = ["a", "b"] as const
      export function score(items: Item<string>[], min: Rating = 3): { total: number; ok: boolean } {
        let total: number = 0
        for (const item of items) {
          const n = (item.tags ?? []).length as number
          total = total + n
        }
        return { total, ok: total >= min && total < LIMIT }
      }
    `,
    destructuring: `
      export function pick({ a, b: { c = 1 } = {}, ...rest }: Props, [x, , y]: [number, number, number]): number {
        const { d, e }: { d: number; e: number } = rest as any
        return a + c + d + e + x + y
      }
    `,
    imports: `
      import type { Props } from "./types"
      import { type Helper, format, parse as parseIt } from "host"
      export function run(p: Props): string {
        return format(parseIt(p.value)!)
      }
    `,
    predicates: `
      function isStr(x: unknown): x is string { return typeof x === "string" }
      export function count(xs: unknown[]): number {
        let n = 0
        for (const x of xs) { if (isStr(x)) { n = n + 1 } }
        return n satisfies number
      }
    `,
    generics: `
      function first<T extends { id: string }, U = T[]>(xs: readonly T[], fallback: T | null): T | null {
        const head: T | undefined = xs[0]
        return head ?? fallback
      }
      export { first }
    `,
    arrows: `
      export function view(state: State): string[] {
        const fmt = (n: number, unit: string = "px") => [\`\${n}\${unit}\`]
        const pairs = Object.entries(state.sizes as Record<string, number>)
        return pairs.map(([k, v]: [string, number]) => k + fmt(v)[0]!)
      }
    `,
    functionTypes: `
      type Handler = { onClick?: (e: { x: number }) => void; keys: Array<keyof State> }
      export function noop(h: Handler, cb: <T>(x: T) => T, map: Map<string, Array<Set<number>>>): number {
        return h.keys.length
      }
    `,
    switchReducer: `
      type Action = { type: "add"; value: number } | { type: "reset" }
      export function reducer(state: { n: number }, action: Action): { n: number } {
        switch (action.type) {
          case "add":
            return { ...state, n: state.n + action.value }
          case "reset": {
            return { n: 0 }
          }
          default:
            return state
        }
      }
    `,
  }

  it.each(Object.entries(cases))("%s", (_name, src) => {
    const js = ts.transpileModule(src, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
        verbatimModuleSyntax: true,
      },
    }).outputText
    expect(stripMetadata(parseSrc(src))).toEqual(stripMetadata(parseSrc(js)))
  })
})

// ---------------------------------------------------------------------------
// Linear scaling
// ---------------------------------------------------------------------------

describe("linear scaling", () => {
  function timeIt(f: () => void): number {
    const start = performance.now()
    f()
    return performance.now() - start
  }

  // Compares the fastest of several interleaved front-end runs at each size.
  // A GC pause or scheduling gap in one sample cannot pass for superlinear
  // growth, while a quadratic front end still slows every sample. Over an 8x
  // step, linear growth measures about 9 and quadratic growth about 64.
  //
  // Each sample repeats the measurement so its total outlasts a coarse clock:
  // the browser engines quantize `performance.now()` to 0.1-1 ms, and a single
  // scan of the small source can round to 0 there and divide by zero.
  function growth(
    build: (n: number) => string,
    small: number,
    large: number
  ): number {
    const big = resolveLimits({ maxSourceLength: 262_144 })
    const sources = [build(small), build(large)]
    const fastest = [Infinity, Infinity]
    const repetitions = 4
    for (let i = 0; i < 5; i++) {
      sources.forEach((src, j) => {
        const ms = timeIt(() => {
          for (let run = 0; run < repetitions; run += 1) {
            bind(src, parse(src, scan(src, big), big), new Map())
          }
        })
        fastest[j] = Math.min(fastest[j]!, ms / repetitions)
      })
    }
    return fastest[1]! / fastest[0]!
  }

  it('rejects "(".repeat(16_000) quickly', () => {
    const src = "(".repeat(16_000)
    const ms = timeIt(() => {
      expect(errorOf(() => scan(src, limits)).code).toBe("SYNTAX_ERROR")
    })
    expect(ms).toBeLessThan(200)
  })

  it("rejects 16k balanced nested parens with DEPTH_LIMIT quickly", () => {
    const src = fn(`return ${"(".repeat(16_000)}1${")".repeat(16_000)}`)
    const ms = timeIt(() => {
      expect(errorOf(() => front(src)).code).toBe("DEPTH_LIMIT")
    })
    expect(ms).toBeLessThan(200)
  })

  it("scans a long string literal", () => {
    const src = fn(`return "${"a".repeat(60_000)}"`)
    const mod = front(src)
    const value = firstReturn(mod)
    expect(value.kind === "lit" && (value.value as string).length).toBe(60_000)
  })

  it("parses arrow heads in O(1) (no re-scan of parameter lists)", () => {
    const build = (n: number): string => {
      const elems = Array.from(
        { length: n },
        (_, i) => `(a${i}: number, b: string = "x") => a${i}`
      ).join(",\n")
      return `const ARROWS = [\n${elems}\n]\nexport function f() { return ARROWS }`
    }
    expect(growth(build, 500, 4000)).toBeLessThan(24)
  })

  it("parses many statements linearly", () => {
    const build = (n: number): string =>
      fn(
        Array.from(
          { length: n },
          (_, i) => `const v${i} = (a?.b ?? 1) + ${i}`
        ).join("\n") + "\nreturn 0"
      )
    expect(growth(build, 625, 5000)).toBeLessThan(24)
  })
})

// ---------------------------------------------------------------------------
// bind
// ---------------------------------------------------------------------------

describe("bind", () => {
  it.each(["function", "module"] as const)(
    "enforces the slot cap when binding a %s",
    (scope) => {
      const source = "const [value] = []; export function run() { return 1 }"
      const parsed = parseSrc(source)
      const names = Array.from(
        { length: MAX_SLOTS + 1 },
        (_, i): ParsedParam => ({ kind: "id", name: `v${i}`, offset: 7 })
      )
      function bindNames(count: number) {
        const bindings = names.slice(0, count)
        const mod: ParsedModule =
          scope === "function"
            ? {
                ...parsed,
                consts: [],
                functions: [{ ...parsed.functions[0]!, params: bindings }],
              }
            : {
                ...parsed,
                consts: [
                  {
                    ...parsed.consts[0]!,
                    param: { kind: "arr", elems: bindings, offset: 6 },
                  },
                ],
              }
        return bind(source, mod, new Map())
      }
      const bound = bindNames(MAX_SLOTS)
      expect(
        scope === "function"
          ? bound.functions[0]!.slotCount
          : bound.constSlotCount
      ).toBe(MAX_SLOTS)
      expect(errorOf(() => bindNames(MAX_SLOTS + 1))).toMatchObject({
        code: "SLOT_LIMIT",
        category: "limit",
        span: { line: 1, column: 8 },
      })
    }
  )

  it("resolves params, locals, consts and functions to slots", () => {
    const mod = front(`
      const BASE = 10
      const { lo, hi } = { lo: 1, hi: BASE }
      function clamp(x: number) { return x < lo ? lo : x > hi ? hi : x }
      export function run(n: number) {
        const k = n + BASE
        return clamp(k)
      }
    `)
    expect(mod.constSlotCount).toBe(3)
    expect(mod.consts.map((c) => c.param.kind)).toEqual(["id", "obj"])
    expect(mod.exports).toEqual(["run"])
    expect(mod.exportFnIds.get("run")).toBe(1)
    const run = mod.functions[1]!
    expect(run.slotCount).toBe(2)
    expect(run.params).toEqual([
      { kind: "id", slot: 0, offset: expect.any(Number) },
    ])
    expect(stripMetadata(firstReturn(mod))).toBeDefined()
    const ret = run.body[1]!
    expect(stripMetadata(ret)).toEqual({
      kind: "return",
      value: {
        kind: "callFn",
        fnId: 0,
        args: [{ kind: "slot", loc: { kind: "local", slot: 1 } }],
      },
    })
  })

  it("maps builtins and lets locals shadow them", () => {
    const mod = front(
      fn(
        "const r = Math.round(a)\nconst n = Number(b)\nconst ks = Object.keys(a)\nconst f = Math.max\nreturn [r, n, ks, f, String]"
      )
    )
    const body = mod.functions[0]!.body
    expect(stripMetadata(body[0])).toMatchObject({
      init: { kind: "callBuiltin", name: "Math.round" },
    })
    expect(stripMetadata(body[1])).toMatchObject({
      init: { kind: "callBuiltin", name: "Number" },
    })
    expect(stripMetadata(body[2])).toMatchObject({
      init: { kind: "callBuiltin", name: "Object.keys" },
    })
    expect(stripMetadata(body[3])).toMatchObject({
      init: { kind: "builtin", name: "Math.max" },
    })

    const shadowed = front(
      fn("const Math = { round: (x: number) => x }\nreturn Math.round(a)")
    )
    const ret = firstReturn(shadowed)
    expect(ret.kind).toBe("chain")
    expect(codeOf(fn("return Math.random()"))).toBe("UNKNOWN_IDENTIFIER")
    expect(codeOf(fn("return Math"))).toBe("UNKNOWN_IDENTIFIER")
    expect(codeOf(fn("return JSON.parse(a)"))).toBe("UNKNOWN_IDENTIFIER")
    expect(
      codeOf(
        "import { Math } from 'm'\nexport function f() { return Math(1) }",
        { m: ["Math"] }
      )
    ).toBe("OK")
  })

  it("rejects ambient globals as unknown identifiers", () => {
    for (const name of [
      "globalThis",
      "window",
      "document",
      "process",
      "console",
    ]) {
      expect(codeOf(fn(`return ${name}`))).toBe("UNKNOWN_IDENTIFIER")
    }
  })

  it("validates, dedupes and sorts used imports", () => {
    const mod = front(
      `
      import { zeta, alpha, unused } from "b"
      import { beta } from "a"
      export function f(x: number) { return [zeta(x), alpha(x), beta(alpha(1))] }
    `,
      { a: ["beta"], b: ["zeta", "alpha", "unused"] }
    )
    expect(mod.imports).toEqual([
      { module: "a", name: "beta" },
      { module: "b", name: "alpha" },
      { module: "b", name: "zeta" },
    ])
    const ret = firstReturn(mod)
    expect(stripMetadata(ret)).toMatchObject({
      kind: "array",
      elems: [
        { value: { kind: "callImport", importIndex: 2 } },
        { value: { kind: "callImport", importIndex: 1 } },
        {
          value: {
            kind: "callImport",
            importIndex: 0,
            args: [{ kind: "callImport", importIndex: 1 }],
          },
        },
      ],
    })
    expect(
      codeOf('import { nope } from "a"\nexport function f() { return 1 }', {
        a: ["beta"],
      })
    ).toBe("UNKNOWN_IMPORT")
    expect(
      codeOf('import { x } from "zzz"\nexport function f() { return 1 }', {
        a: ["x"],
      })
    ).toBe("UNKNOWN_IMPORT")
  })

  it.each([
    ["bare reference", "return h"],
    ["stored", "const g = h\nreturn g"],
    ["passed as argument", "return a.map(h)"],
    ["member access", "return h.name"],
    ["in object", "return { h }"],
  ])("enforces call-only imports: %s", (_name, body) => {
    expect(codeOf(`import { h } from "m"\n${fn(body)}`, { m: ["h"] })).toBe(
      "IMPORT_NOT_VALUE"
    )
  })

  it("allows calling imports and chaining on the result", () => {
    expect(
      codeOf(`import { h } from "m"\n${fn("return h(a).length + h(b)?.x")}`, {
        m: ["h"],
      })
    ).toBe("OK")
  })

  it("stores functions once and aliases exports to the same fnId", () => {
    const mod = front(`
      function area(w: number, h: number) { return w * h }
      export function main() { return area(1, 2) }
      export { area, area as size }
      const twice = (x: number) => x * 2
      export { twice }
    `)
    expect(mod.exports).toEqual(["area", "main", "size", "twice"])
    expect(mod.exportFnIds.get("area")).toBe(0)
    expect(mod.exportFnIds.get("size")).toBe(0)
    expect(mod.exportFnIds.get("main")).toBe(1)
    expect(mod.functions.length).toBe(3)
    expect(mod.functions.map((f) => f.id)).toEqual([0, 1, 2])
    expect(mod.functions[2]!.name).toBe("twice")
  })

  it.each([
    [
      "duplicate top-level",
      "function a() {}\nconst a = 1",
      "DUPLICATE_BINDING",
    ],
    [
      "duplicate import",
      'import { x } from "m"\nconst x = 1',
      "DUPLICATE_BINDING",
    ],
    ["duplicate local", fn("const x = 1\nlet x = 2"), "DUPLICATE_BINDING"],
    [
      "param vs body let",
      "export function f(x: number) { let x = 1 }",
      "DUPLICATE_BINDING",
    ],
    [
      "duplicate param",
      "export function f(x: number, x: number) {}",
      "DUPLICATE_BINDING",
    ],
    [
      "duplicate export",
      "function a() {}\nexport { a, a }",
      "DUPLICATE_BINDING",
    ],
    ["export const non-fn", "export const x = 1", "MISSING_EXPORT"],
    ["export const value", "const a = 1\nexport { a }", "MISSING_EXPORT"],
    ["export unknown", "export { nope }", "MISSING_EXPORT"],
    ["unknown identifier", fn("return nope"), "UNKNOWN_IDENTIFIER"],
    ["const reassign", fn("const x = 1\nx = 2"), "CONST_REASSIGN"],
    ["param reassign", fn("a = 2"), "CONST_REASSIGN"],
    [
      "top const reassign",
      "const K = 1\nexport function f() { K = 2 }",
      "CONST_REASSIGN",
    ],
    [
      "function reassign",
      "function g() {}\nexport function f() { g = 2 }",
      "CONST_REASSIGN",
    ],
    [
      "for-of const reassign",
      fn("for (const x of a) { x = 1 }"),
      "CONST_REASSIGN",
    ],
    [
      "closure mutation",
      fn("let n = 0\nconst inc = () => { n = n + 1 }\nreturn inc"),
      "CLOSURE_MUTATION",
    ],
    [
      "deep closure mutation",
      fn("let n = 0\nconst g = () => () => { n = 1 }\nreturn g"),
      "CLOSURE_MUTATION",
    ],
    [
      "non-constant init (call fn)",
      "function g() { return 1 }\nconst K = g()",
      "NON_CONSTANT_INIT",
    ],
    [
      "non-constant init (builtin)",
      "const K = Math.max(1, 2)",
      "NON_CONSTANT_INIT",
    ],
    [
      "non-constant init (method)",
      "const K = [1, 2].map((x) => x)",
      "NON_CONSTANT_INIT",
    ],
    [
      "non-constant init (import)",
      'import { h } from "m"\nconst K = h()',
      "NON_CONSTANT_INIT",
    ],
    ["non-constant init (iife)", "const K = (() => 1)()", "NON_CONSTANT_INIT"],
    [
      "const used before declaration",
      "const A = B\nconst B = 1",
      "UNKNOWN_IDENTIFIER",
    ],
    [
      "top-level pattern self-default TDZ",
      "const [a = a] = []",
      "UNKNOWN_IDENTIFIER",
    ],
    [
      "top-level pattern initializer TDZ",
      "const [a, b] = [a]",
      "UNKNOWN_IDENTIFIER",
    ],
    ["local TDZ", fn("const x = x + 1"), "UNKNOWN_IDENTIFIER"],
    [
      "forward closure TDZ across outer shadow",
      "const x = 1\nexport function f() { const read = () => x\nconst x = 2\nreturn read() }",
      "UNKNOWN_IDENTIFIER",
    ],
    [
      "synchronous forward TDZ across outer shadow",
      "const x = 1\nexport function f() { const y = x\nconst x = 2\nreturn y }",
      "UNKNOWN_IDENTIFIER",
    ],
    [
      "block forward closure TDZ across outer shadow",
      "const x = 1\nexport function f() { { const read = () => x\nconst x = 2\nreturn read() } }",
      "UNKNOWN_IDENTIFIER",
    ],
    [
      "switch case forward TDZ across outer shadow",
      "const x = 1\nexport function f(v: number) { switch (v) { case x: { const y = 1\nreturn y }\ncase 2: const x = 2\nreturn x } }",
      "UNKNOWN_IDENTIFIER",
    ],
    [
      "local arrow self-reference",
      fn("const g = () => g()"),
      "UNKNOWN_IDENTIFIER",
    ],
    ["for-of TDZ", fn("for (const x of x) {}"), "UNKNOWN_IDENTIFIER"],
    ["break outside loop", fn("break"), "SYNTAX_ERROR"],
    [
      "continue in switch only",
      fn("switch (a) { case 1: continue }"),
      "SYNTAX_ERROR",
    ],
    [
      "break inside nested arrow",
      fn("for (const x of a) { const g = () => { break } }"),
      "SYNTAX_ERROR",
    ],
    [
      "builtin member on global fn",
      fn("return String.fromCharCode(1)"),
      "UNKNOWN_IDENTIFIER",
    ],
  ] as const)("refuses %s", (_name, src, code) => {
    expect(codeOf(src, { m: ["h", "x"] })).toBe(code)
  })

  it("allows top-level constants built from earlier constants and arrows", () => {
    const mod = front(`
      const A = 1
      const B = { a: A, list: [A, A + 1], label: \`n=\${A}\` }
      const helper = (x: number) => x + B.a + C
      const C = 3
      export function f() { return helper(A) }
    `)
    expect(mod.constSlotCount).toBe(4)
    expect(mod.consts[2]!.init).toMatchObject({
      kind: "slot",
      loc: { kind: "fn" },
    })
  })

  it("allows let mutation inside the owning function only", () => {
    expect(
      codeOf(
        fn(
          "let n = 0\nfor (const x of a) { n = n + x }\nconst g = () => n\nreturn g()"
        )
      )
    ).toBe("OK")
  })

  it("assigns captures through multiple function levels", () => {
    const mod = front(
      fn(
        "const k = 1\nconst g = (x: number) => (y: number) => x + y + k\nreturn g"
      )
    )
    const outer = mod.functions[0]!
    expect(outer.captures).toEqual([])
    const g = mod.functions[1]!
    const inner = mod.functions[2]!
    expect(g.captures).toEqual([{ from: "local", slot: 2 }])
    expect(inner.captures).toEqual([
      { from: "local", slot: 0 },
      { from: "capture", slot: 0 },
    ])
    expect(stripMetadata(inner.body[0])).toEqual({
      kind: "return",
      value: {
        kind: "binary",
        op: "+",
        left: {
          kind: "binary",
          op: "+",
          left: { kind: "slot", loc: { kind: "capture", slot: 0 } },
          right: { kind: "slot", loc: { kind: "local", slot: 0 } },
        },
        right: { kind: "slot", loc: { kind: "capture", slot: 1 } },
      },
    })
  })

  it("gives sibling and shadowing blocks distinct slots", () => {
    const mod = front(
      fn(`
        const x = 1
        if (a) { const x = 2; const y = x } else { const x = 3 }
        { const x = 4 }
        for (const x of b) { const x2 = x }
        return x`)
    )
    const f = mod.functions[0]!
    expect(f.slotCount).toBe(2 + 1 + 2 + 1 + 1 + 1 + 1)
    const slots: number[] = []
    const visit = (
      stmts: readonly import("../src/ast.js").BoundStmt[]
    ): void => {
      for (const s of stmts) {
        if (s.kind === "bindParam" && s.param.kind === "id") {
          slots.push(s.param.slot)
        }
        if (s.kind === "if") {
          visit(s.then)
          visit(s.else ?? [])
        }
        if (s.kind === "forOf") {
          if (s.param.kind === "id") {
            slots.push(s.param.slot)
          }
          visit(s.body)
        }
      }
    }
    visit(f.body)
    expect(new Set(slots).size).toBe(slots.length)
    expect(stripMetadata(f.body[f.body.length - 1])).toEqual({
      kind: "return",
      value: { kind: "slot", loc: { kind: "local", slot: 2 } },
    })
  })

  it("binds calls on locals as callExpr and methods as chain links", () => {
    const mod = front(
      fn("const g = (x: number) => x\nreturn [g(1), a.map(g), g?.(2)]")
    )
    const ret = firstReturn(mod)
    expect(stripMetadata(ret)).toMatchObject({
      kind: "array",
      elems: [
        { value: { kind: "callExpr", callee: { kind: "slot" } } },
        {
          value: {
            kind: "chain",
            links: [{ kind: "member", prop: "map" }, { kind: "call" }],
          },
        },
        { value: { kind: "chain", links: [{ kind: "call", optional: true }] } },
      ],
    })
  })

  it("computes a conservative stackHeight", () => {
    const shallow = front(fn("return 1")).functions[0]!
    const deep = front(
      fn("if (a) { for (const x of b) { return [{ v: x + 1 }] } }")
    ).functions[0]!
    expect(shallow.stackHeight).toBeGreaterThanOrEqual(3)
    expect(deep.stackHeight).toBeGreaterThan(shallow.stackHeight + 4)
  })

  it("rejects TDZ in destructuring defaults but allows earlier names", () => {
    expect(codeOf(fn("const { x, y = x } = a\nreturn y"))).toBe("OK")
    expect(codeOf(fn("const { y = x, x } = a\nreturn y"))).toBe(
      "UNKNOWN_IDENTIFIER"
    )
  })

  it("reports bind errors with spans", () => {
    const err = errorOf(() => front("export function f() {\n  return nope\n}"))
    expect(err.code).toBe("UNKNOWN_IDENTIFIER")
    expect(err.span).toEqual({ line: 2, column: 10 })
  })
})
