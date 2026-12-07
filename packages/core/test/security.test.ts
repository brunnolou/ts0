import { describe, expect, it } from "vitest"
import { compile, Ts0Error, type Ts0ErrorCode } from "../src/index.js"

function expectTs0ErrorIn(
  fn: () => unknown,
  allowedCodes: readonly Ts0ErrorCode[]
): Ts0Error {
  try {
    fn()
  } catch (err) {
    expect(err).toBeInstanceOf(Ts0Error)
    const ts0Err = err as Ts0Error
    expect(allowedCodes).toContain(ts0Err.code)
    return ts0Err
  }
  throw new Error(
    `Expected Ts0Error in [${allowedCodes.join(", ")}] but succeeded`
  )
}

function expectRejectedCompileOrCall(
  source: string,
  allowedCodes: readonly Ts0ErrorCode[],
  exportName = "main",
  args: readonly never[] = []
): Ts0Error {
  return expectTs0ErrorIn(() => {
    const prog = compile(source)
    return prog.call(exportName, args)
  }, allowedCodes)
}

describe("security: disallowed syntax, globals, and Trojan Source", () => {
  it("rejects ambient globals, dynamic code execution, classes, loops, mutation, and dangerous operators", () => {
    const syntaxOrCompileFail: readonly Ts0ErrorCode[] = [
      "DISALLOWED_SYNTAX",
      "SYNTAX_ERROR",
      "ASI_HAZARD",
      "UNKNOWN_IDENTIFIER",
      "DISALLOWED_CALL",
      "UNSUPPORTED_TYPE",
      "CONST_REASSIGN",
    ]

    const bannedSnippets = [
      `export function main() { return eval("1 + 1") }`,
      `export function main() { return new Function("return 1")() }`,
      `export function main() { return Function("return 1")() }`,
      `export function main() { return globalThis }`,
      `export function main() { return window }`,
      `export function main() { return process }`,
      `export function main() { return require("fs") }`,
      `export function main() { return import("./evil.js") }`,
      `export function main() { return import.meta }`,
      `class Foo { x = 1 } export function main() { return new Foo() }`,
      `export function main() { return this }`,
      `export function main() { with ({ a: 1 }) { return a } }`,
      `export function main() { while (true) {} }`,
      `export function main() { do {} while (true) }`,
      `export function main() { for (let i = 0; i < 3; i = i + 1) {} }`,
      `export function main() { for (const k in { a: 1 }) { return k } }`,
      `export function main() { try { return 1 } catch { return 2 } }`,
      `export function main() { throw "boom" }`,
      `export function main() { debugger; return 1 }`,
      `export function main() { var x = 1; return x }`,
      `export function main() { const o = { a: 1 }; delete o.a; return o }`,
      `export async function main() { return await 1 }`,
      `export function* main() { yield 1 }`,
      `export function main() { let x = 1; return x++ }`,
      `export function main() { let x = 1; return ++x }`,
      `export function main() { let x = 1; x += 2; return x }`,
      `export function main() { const o = { a: 1 }; o.a = 2; return o }`,
      `export function main() { const a = [1]; a[0] = 2; return a }`,
      `export function main() { return 1 & 2 }`,
      `export function main() { return 1 | 2 }`,
      `export function main() { return 1 ^ 2 }`,
      `export function main() { return ~1 }`,
      `export function main() { return 1 << 2 }`,
      `export function main() { return 2 ** 3 }`,
      `export function main() { return (1, 2) }`,
      `export function main() { return "a" in { a: 1 } }`,
      `export function main() { return [] instanceof Array }`,
      `export function main() { return /abc/ }`,
      `export function main() { return 10n }`,
      `export function main() { return\n1 }`,
      `export function main() { outer: for (const x of [1]) { break outer } }`,
    ]

    for (const src of bannedSnippets) {
      expectRejectedCompileOrCall(src, syntaxOrCompileFail)
    }
  })

  it("blocks mutating array methods and non-constant module initializers", () => {
    const mutators = [
      `export function main() { const a = [1, 2]; a.push(3); return a }`,
      `export function main() { const a = [1, 2]; a.pop(); return a }`,
      `export function main() { const a = [1, 2]; a.shift(); return a }`,
      `export function main() { const a = [1, 2]; a.unshift(0); return a }`,
      `export function main() { const a = [1, 2]; a.splice(0, 1); return a }`,
      `export function main() { const a = [2, 1]; a.sort(); return a }`,
      `export function main() { const a = [1, 2]; a.reverse(); return a }`,
      `export function main() { const a = [1, 2]; a.fill(0); return a }`,
      `export function main() { const a = [1, 2]; a.copyWithin(0, 1); return a }`,
    ]
    for (const src of mutators) {
      expectRejectedCompileOrCall(src, [
        "DISALLOWED_METHOD",
        "DISALLOWED_SYNTAX",
        "TYPE_ERROR",
      ])
    }

    expectRejectedCompileOrCall(
      `
      function helper() { return 42 }
      const bad = helper()
      export function main() { return bad }
      `,
      ["NON_CONSTANT_INIT", "DISALLOWED_SYNTAX"]
    )
  })

  it("suggests immutable replacements for unsupported array methods", () => {
    expect(() => compile("export const main = () => [2, 1].sort()")).toThrow(
      expect.objectContaining({
        code: "DISALLOWED_METHOD",
        message: expect.stringContaining("Use toSorted()"),
      })
    )
    const program = compile("export const main = (value) => value.reverse()")
    expect(() => program.call("main", [[1, 2]])).toThrow(
      expect.objectContaining({
        code: "DISALLOWED_METHOD",
        message: expect.stringContaining("Use toReversed()"),
      })
    )
    expect(
      compile("export const main = () => ({ sort: () => 2 }).sort()").call(
        "main"
      )
    ).toBe(2)
    expect(
      compile("export const main = () => [2, 1].sort?.()").call("main")
    ).toBeUndefined()
  })

  it("blocks Trojan Source bidirectional control characters everywhere", () => {
    const bidiChars = [
      "\u202E",
      "\u202A",
      "\u202B",
      "\u202C",
      "\u202D",
      "\u2066",
      "\u2067",
      "\u2068",
      "\u2069",
      "\u200E",
      "\u200F",
      "\u061C",
    ]

    for (const ch of bidiChars) {
      expectTs0ErrorIn(
        () => compile(`// comment ${ch}\nexport function main() { return 1 }`),
        ["TROJAN_SOURCE"]
      )
      expectTs0ErrorIn(
        () => compile(`export function main() { return "text${ch}" }`),
        ["TROJAN_SOURCE"]
      )
      expectTs0ErrorIn(
        () => compile(`export function main() { return \`tpl${ch}\` }`),
        ["TROJAN_SOURCE"]
      )
    }
  })
})

describe("security: prototype isolation and reserved keys", () => {
  it("blocks __proto__ everywhere while allowing constructor/toString/hasOwnProperty as data keys", () => {
    expectRejectedCompileOrCall(
      `export function main() { return { __proto__: { polluted: true } } }`,
      ["RESERVED_KEY", "DISALLOWED_SYNTAX", "SYNTAX_ERROR"]
    )
    expectRejectedCompileOrCall(
      `export function main() { return { ["__proto__"]: { polluted: true } } }`,
      ["RESERVED_KEY"]
    )
    expectRejectedCompileOrCall(
      `export function main() { return Object.fromEntries([["__proto__", { polluted: true }]]) }`,
      ["RESERVED_KEY"]
    )
    expectRejectedCompileOrCall(
      `export function main(o: Record<string, unknown>) { return o.__proto__ }`,
      ["RESERVED_KEY"]
    )
    const dynProtoProg = compile(
      `export function main(o: Record<string, unknown>) { const k = "__proto__"; return o[k] }`
    )
    expect(dynProtoProg.call("main", [{ a: 1 }])).toBeUndefined()
    expect(
      (Object.prototype as Record<string, unknown>).polluted
    ).toBeUndefined()

    const allowedDataProg = compile(`
      export function main() {
        const lit = { constructor: "c", toString: "t", hasOwnProperty: "h", prototype: "p" }
        const built = Object.fromEntries([
          ["constructor", 1],
          ["toString", 2],
          ["hasOwnProperty", 3],
          ["prototype", 4],
        ])
        return { lit, built, readCtor: lit.constructor }
      }
    `)
    expect(allowedDataProg.call("main")).toEqual({
      lit: {
        constructor: "c",
        toString: "t",
        hasOwnProperty: "h",
        prototype: "p",
      },
      built: {
        constructor: 1,
        toString: 2,
        hasOwnProperty: 3,
        prototype: 4,
      },
      readCtor: "c",
    })
  })

  it("never exposes JS Function via .constructor on objects, arrays, strings, or closures", () => {
    const probes = [
      `export function main() { const f = ({}).constructor; return f("return 1")() }`,
      `export function main() { const f = [].constructor; return f("return 1")() }`,
      `export function main() { const f = "a".constructor; return f("return 1")() }`,
      `export function main() { const g = (x: number) => x; const f = g.constructor; return f("return 1")() }`,
      `export function main() { const f = ({})["const" + "ructor"]; return f("return 1")() }`,
    ]
    for (const src of probes) {
      expectRejectedCompileOrCall(src, [
        "TYPE_ERROR",
        "DISALLOWED_CALL",
        "DISALLOWED_METHOD",
        "RESERVED_KEY",
      ])
    }
  })

  it("prevents closure mutation of outer let bindings and const reassignment", () => {
    expectRejectedCompileOrCall(
      `
      export function main() {
        let count = 0
        const inc = () => {
          count = count + 1
          return count
        }
        return inc()
      }
      `,
      ["CLOSURE_MUTATION"]
    )

    expectRejectedCompileOrCall(
      `
      export function main() {
        const x = 1
        x = 2
        return x
      }
      `,
      ["CONST_REASSIGN"]
    )
  })
})

describe("security: stack, fuel, memory, and DAG resource exhaustion", () => {
  it("converts self and mutual recursion stack overflows into Ts0Error(STACK_OVERFLOW)", () => {
    const selfRec = compile(`
      export function f(n: number): number {
        return f(n + 1)
      }
    `)
    const err1 = expectTs0ErrorIn(
      () => selfRec.call("f", [0]),
      ["STACK_OVERFLOW"]
    )
    expect(err1).not.toBeInstanceOf(RangeError)

    const mutualRec = compile(`
      function a(n: number): number {
        return b(n + 1)
      }
      function b(n: number): number {
        return a(n + 1)
      }
      export function main() {
        return a(0)
      }
    `)
    const err2 = expectTs0ErrorIn(
      () => mutualRec.call("main"),
      ["STACK_OVERFLOW"]
    )
    expect(err2).not.toBeInstanceOf(RangeError)
  })

  it("enforces AST depth, source length, token limits, and fuel budgets", () => {
    const deepExpr = `${"(".repeat(64)}1${")".repeat(64)}`
    expectTs0ErrorIn(
      () => compile(`export function main() { return ${deepExpr} }`),
      ["DEPTH_LIMIT"]
    )

    expectTs0ErrorIn(
      () =>
        compile("export function main() { return 1 + 2 }", {
          limits: { maxSourceLength: 10 },
        }),
      ["SOURCE_LIMIT"]
    )

    const manyTokens = `export function main() { return ${Array.from({ length: 600 }, () => "1").join("+")} }`
    expectTs0ErrorIn(
      () =>
        compile(manyTokens, {
          limits: { maxSourceLength: 2000 },
        }),
      ["TOKEN_LIMIT", "SOURCE_LIMIT", "DEPTH_LIMIT"]
    )

    const fuelHog = compile(
      `
      export function main() {
        const arr = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
        let total = 0
        for (const a of arr) {
          for (const b of arr) {
            for (const c of arr) {
              total = total + a + b + c
            }
          }
        }
        return total
      }
    `,
      { limits: { maxFuel: 150 } }
    )
    expectTs0ErrorIn(() => fuelHog.call("main"), ["FUEL_EXCEEDED"])
  })

  it("stops repeat, string doubling, Unicode expansion, join, and 40x DAG bombs", () => {
    const repeatProg = compile(
      `export function main() { return "a".repeat(1000000) }`,
      { limits: { maxMemory: 1000 } }
    )
    expectTs0ErrorIn(() => repeatProg.call("main"), ["MEMORY_LIMIT"])

    const doubleProg = compile(
      `
      export function main() {
        let s = "abcd"
        for (const _ of [1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20]) {
          s = s + s
        }
        return s.length
      }
    `,
      { limits: { maxMemory: 2000 } }
    )
    expectTs0ErrorIn(() => doubleProg.call("main"), ["MEMORY_LIMIT"])

    // "\uFB03" ("ffi" ligature) expands 3x under .toUpperCase() -> "FFI"
    const caseBombProg = compile(
      `
      export function main() {
        const s = "\uFB03".repeat(400)
        return s.toUpperCase().length
      }
    `,
      { limits: { maxMemory: 1000 } }
    )
    expectTs0ErrorIn(() => caseBombProg.call("main"), ["MEMORY_LIMIT"])

    const joinBombProg = compile(
      `
      export function main() {
        const sep = "x".repeat(400)
        return ["a", "b", "c", "d", "e"].join(sep)
      }
    `,
      { limits: { maxMemory: 1000 } }
    )
    expectTs0ErrorIn(() => joinBombProg.call("main"), ["MEMORY_LIMIT"])

    // 40-step [x, x] DAG doubling (2^40 nodes if unchecked) must fail early by construction.
    const dagProg = compile(`
      export function main() {
        let x: unknown = [1, 2]
        for (const _ of [
          1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
          11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
          21, 22, 23, 24, 25, 26, 27, 28, 29, 30,
          31, 32, 33, 34, 35, 36, 37, 38, 39, 40,
        ]) {
          x = [x, x]
        }
        return x
      }
    `)
    expectTs0ErrorIn(() => dagProg.call("main"), ["MEMORY_LIMIT"])
  })
})

describe("security: capability imports, limits validation, and closure egress", () => {
  it("enforces Map-snapshotted import capabilities and call-position-only imports", () => {
    // Prototype constructor attack on imports must be blocked via Map snapshot.
    expectTs0ErrorIn(
      () =>
        compile(
          `
          import { constructor } from "host"
          export function main() {
            return constructor("return 1")
          }
          `,
          { imports: { host: { greet: () => "hi" } } }
        ),
      ["UNKNOWN_IMPORT"]
    )

    expectTs0ErrorIn(
      () =>
        compile(
          `
          import { toString } from "host"
          export function main() {
            return toString()
          }
          `,
          { imports: { host: { greet: () => "hi" } } }
        ),
      ["UNKNOWN_IMPORT"]
    )

    // Imports cannot be treated as first-class values.
    const valuePosSnippets = [
      `import { greet } from "host"\nexport function main() { const f = greet; return f() }`,
      `import { greet } from "host"\nexport function main() { return [greet] }`,
      `import { greet } from "host"\nexport function main() { return greet }`,
      `import { greet } from "host"\nfunction apply(f: () => string) { return f() }\nexport function main() { return apply(greet) }`,
    ]
    for (const src of valuePosSnippets) {
      expectTs0ErrorIn(
        () => compile(src, { imports: { host: { greet: () => "hi" } } }),
        ["IMPORT_NOT_VALUE"]
      )
    }

    // Getter / symbol attacks on imports object must fail without invoking getters.
    let getterCalled = false
    const badImports = {
      get host() {
        getterCalled = true
        return { greet: () => "hi" }
      },
    }
    expectTs0ErrorIn(
      () =>
        compile(`export function main() { return 1 }`, {
          imports: badImports as never,
        }),
      ["INVALID_INPUT"]
    )
    expect(getterCalled).toBe(false)

    const symImports = { [Symbol("mod")]: { greet: () => "hi" } }
    expectTs0ErrorIn(
      () =>
        compile(`export function main() { return 1 }`, {
          imports: symImports as never,
        }),
      ["INVALID_INPUT"]
    )
  })

  it("refuses invalid limits strictly without clamping", () => {
    const src = `export function main() { return 1 }`
    const invalidLimits: unknown[] = [
      null,
      [],
      "100",
      new Map(),
      { maxFuel: Number.NaN },
      { maxFuel: 0 },
      { maxFuel: -10 },
      { maxFuel: 1.5 },
      { maxFuel: Number.POSITIVE_INFINITY },
      { maxFuel: 1_000_001 },
      { maxMemory: 0 },
      { maxMemory: 524_289 },
      { maxSourceLength: 0 },
      { maxSourceLength: 262_145 },
      {
        get maxFuel() {
          return 10
        },
      },
    ]
    for (const limits of invalidLimits) {
      expectTs0ErrorIn(
        () => compile(src, { limits: limits as never }),
        ["INVALID_LIMIT"]
      )
    }
  })

  it("rejects closures returned directly, nested in objects/arrays, or passed to host imports", () => {
    const prog = compile(
      `
      import { sink } from "host"
      export function retFn() {
        return (x: number) => x + 1
      }
      export function retObjWithFn() {
        return { ok: 1, fn: () => 2 }
      }
      export function retArrWithFn() {
        return [1, () => 2]
      }
      export function sendFnToHost() {
        return sink({ cb: () => 3 })
      }
    `,
      { imports: { host: { sink: (x) => x } } }
    )

    expectTs0ErrorIn(() => prog.call("retFn"), ["UNSAFE_DATA"])
    expectTs0ErrorIn(() => prog.call("retObjWithFn"), ["UNSAFE_DATA"])
    expectTs0ErrorIn(() => prog.call("retArrWithFn"), ["UNSAFE_DATA"])
    expectTs0ErrorIn(() => prog.call("sendFnToHost"), ["UNSAFE_DATA"])
  })

  it("meters string spread and rest destructuring memory before allocating huge arrays", () => {
    const prog = compile(
      `
      export function spreadAll(s: string) {
        return [...s]
      }
      export function restAll(s: string) {
        const [first, ...rest] = s
        return [first, rest.length]
      }
      export function prefixOnly(s: string) {
        const [a, b] = s
        return [a, b]
      }
    `,
      { limits: { maxMemory: 120, maxFuel: 10_000 } }
    )

    // 50-char string consumes 50 inbound memory, leaving 70 (< 50 * 2 needed to spread).
    const s = "x".repeat(50)
    expectTs0ErrorIn(() => prog.call("spreadAll", [s]), ["MEMORY_LIMIT"])
    expectTs0ErrorIn(() => prog.call("restAll", [s]), ["MEMORY_LIMIT"])
    // Prefix-only array destructuring stops at 2 code points and succeeds under maxMemory: 120.
    expect(prog.call("prefixOnly", [s])).toEqual(["x", "x"])
  })

  it("blocks .constructor escape on first-class builtins", () => {
    expectRejectedCompileOrCall(
      `export function main() { const f = Number; return f.constructor("return 1")() }`,
      ["TYPE_ERROR", "DISALLOWED_METHOD", "UNKNOWN_IDENTIFIER"]
    )
    expectRejectedCompileOrCall(
      `export function main() { return Number.constructor("return 1")() }`,
      ["TYPE_ERROR", "DISALLOWED_METHOD", "UNKNOWN_IDENTIFIER"]
    )
  })

  it("meters frame slot arrays and per-binding SlotCells before allocating", () => {
    const decls = Array.from(
      { length: 500 },
      (_, i) => `const v${i} = ${i}`
    ).join("\n")
    const unreachableSlots = compile(
      `
      export function deadLocals() {
        if (false) {
          ${decls}
        }
        return 1
      }
    `,
      { limits: { maxMemory: 1 } }
    )
    expectTs0ErrorIn(
      () => unreachableSlots.call("deadLocals"),
      ["MEMORY_LIMIT"]
    )

    const loopProg = compile(
      `
      export function loopCells() {
        const xs = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
        let sum = 0
        for (const x of xs) {
          const a = x
          const b = a + 1
          sum = sum + b
        }
        return sum
      }
    `,
      { limits: { maxMemory: 40, maxFuel: 10_000 } }
    )
    expectTs0ErrorIn(() => loopProg.call("loopCells"), ["MEMORY_LIMIT"])
  })

  it("bounds split() and other string/entry intrinsics before native allocation", () => {
    const bigLiteral = "a".repeat(200_000)
    const src = `
      const BIG = "${bigLiteral}"
      export function splitAll() {
        return BIG.split("").length
      }
      export function splitCapped() {
        return BIG.split("", 3)
      }
      export function upperAll() {
        return BIG.toUpperCase()
      }
      export function lowerAll() {
        return BIG.toLowerCase()
      }
      export function sliceHalf() {
        return BIG.slice(0, 100000)
      }
      export function substrHalf() {
        return BIG.substring(0, 100000)
      }
      export function trimAll() {
        return BIG.trim()
      }
      export function keysOfBig() {
        return Object.keys(BIG)
      }
      export function spreadObjBig() {
        return { ...BIG }
      }
    `
    const tightProg = compile(src, {
      limits: {
        maxSourceLength: 262_144,
        maxMemory: 10,
        maxFuel: 1_000_000,
      },
    })
    for (const name of [
      "splitAll",
      "upperAll",
      "lowerAll",
      "sliceHalf",
      "substrHalf",
      "trimAll",
      "keysOfBig",
      "spreadObjBig",
    ]) {
      expectTs0ErrorIn(() => tightProg.call(name), ["MEMORY_LIMIT"])
    }

    const smallSplitProg = compile(src, {
      limits: {
        maxSourceLength: 262_144,
        maxMemory: 20,
        maxFuel: 1_000_000,
      },
    })
    expect(smallSplitProg.call("splitCapped")).toEqual(["a", "a", "a"])

    const spaces = " ".repeat(100)
    const trimSmallOutProg = compile(
      `
      export function trimSpaces() {
        return "${spaces}ok".trim()
      }
    `,
      { limits: { maxMemory: 20, maxFuel: 10_000 } }
    )
    expect(trimSmallOutProg.call("trimSpaces")).toBe("ok")
  })

  it("bounds Unicode case-conversion expansion before native allocation", () => {
    const limits = {
      maxSourceLength: 262_144,
      maxMemory: 100_000,
      maxFuel: 1_000_000,
    }
    const upperProg = compile(
      `export function run() { return "${"ﬃ".repeat(100_000)}".toUpperCase() }`,
      { limits }
    )
    expectTs0ErrorIn(() => upperProg.call("run"), ["MEMORY_LIMIT"])

    const lowerProg = compile(
      `export function run() { return "${"İ".repeat(60_000)}".toLowerCase() }`,
      { limits }
    )
    expectTs0ErrorIn(() => lowerProg.call("run"), ["MEMORY_LIMIT"])

    const contextProg = compile(
      `export function run() { return "${"a".repeat(90_000)}ΟΣ".toLowerCase() }`,
      { limits }
    )
    const out = contextProg.call("run") as string
    expect(out.length).toBe(90_002)
    expect(out.endsWith("ος")).toBe(true)
  })

  it("accumulates object spreads in a bounded Map and meters array literals incrementally", () => {
    const props = Array.from({ length: 200 }, (_, i) => `k${i}: ${i}`).join(",")
    const spreads = Array.from({ length: 600 }, () => "...R").join(",")
    const repeatProg = compile(
      `
      const R = { ${props} }
      export function repeatedSpread() {
        return { ${spreads} }.k199
      }
    `,
      { limits: { maxMemory: 2_000, maxFuel: 1_000_000 } }
    )
    expect(repeatProg.call("repeatedSpread")).toBe(199)

    const manyDistinct = Array.from({ length: 50 }, (_, i) => `p${i}: 1`).join(
      ","
    )
    const distinctProg = compile(
      `
      export function tooManyKeys() {
        return { ${manyDistinct} }
      }
      export function bigArrLit() {
        return [${Array.from({ length: 500 }, () => "1").join(",")}]
      }
    `,
      { limits: { maxMemory: 10, maxFuel: 100_000 } }
    )
    expectTs0ErrorIn(() => distinctProg.call("tooManyKeys"), ["MEMORY_LIMIT"])
    expectTs0ErrorIn(() => distinctProg.call("bigArrLit"), ["MEMORY_LIMIT"])
  })

  it("reserves incremental memory across recursive array, object, template, call, and map evaluation", () => {
    const arrElems = Array.from({ length: 500 }, () => "1").join(",")
    const objProps = Array.from({ length: 100 }, (_, i) => `k${i}: 1`).join(",")
    const manyArgs = Array.from({ length: 500 }, () => "1").join(",")
    const mapItems = Array.from({ length: 400 }, () => "1").join(",")
    const prog = compile(
      `
      const BASE = [${mapItems}]
      export function recArr(n: number): unknown {
        return n <= 0 ? 0 : [${arrElems}, recArr(n - 1)]
      }
      export function recObj(n: number): unknown {
        return n <= 0 ? 0 : { ${objProps}, next: recObj(n - 1) }
      }
      export function recTpl(n: number): string {
        return n <= 0 ? "" : \`${"x".repeat(400)}\${recTpl(n - 1)}\`
      }
      export function recArgs(n: number): number {
        return n <= 0 ? 0 : Math.max(${manyArgs}, recArgs(n - 1))
      }
      export function recMap(n: number): unknown {
        return BASE.map((x, i) => (i === 399 && n > 0 ? recMap(n - 1) : x))
      }
      export function recSort(n: number): unknown {
        return BASE.toSorted((a, b) =>
          n > 0 ? recSort(n - 1).length : Number(a) - Number(b)
        )
      }
    `,
      { limits: { maxMemory: 1_000, maxFuel: 1_000_000 } }
    )

    expectTs0ErrorIn(() => prog.call("recArr", [10]), ["MEMORY_LIMIT"])
    expectTs0ErrorIn(() => prog.call("recObj", [10]), ["MEMORY_LIMIT"])
    expectTs0ErrorIn(() => prog.call("recTpl", [10]), ["MEMORY_LIMIT"])
    expectTs0ErrorIn(() => prog.call("recArgs", [10]), ["MEMORY_LIMIT"])
    expectTs0ErrorIn(() => prog.call("recMap", [10]), ["MEMORY_LIMIT"])
    expectTs0ErrorIn(() => prog.call("recSort", [10]), ["MEMORY_LIMIT"])
  })

  it("meters string-to-number conversions before native Number parsing", () => {
    const bigNum = `${" ".repeat(200_000)}1`
    const iters = Array.from({ length: 1_000 }, () => "0").join(",")
    const prog = compile(
      `
      const S = "${bigNum}"
      const ITERS = [${iters}]
      export function viaNumberLoop() {
        let acc = 0
        for (const _ of ITERS) {
          acc = acc + Number(S)
        }
        return acc
      }
      export function viaUnary(s: string) {
        return +s
      }
      export function viaMath(s: string) {
        return Math.abs(s as unknown as number)
      }
      export function viaEq(s: string) {
        return 1 == (s as unknown as number)
      }
      export function viaArr(s: string) {
        return Number([s])
      }
      export function viaLastIndex(s: string) {
        return [1, 2].lastIndexOf(1, s as unknown as number)
      }
    `,
      {
        limits: {
          maxSourceLength: 250_000,
          maxFuel: 10_000,
          maxMemory: 300_000,
        },
      }
    )

    expectTs0ErrorIn(() => prog.call("viaNumberLoop"), ["FUEL_EXCEEDED"])
    expectTs0ErrorIn(() => prog.call("viaUnary", [bigNum]), ["FUEL_EXCEEDED"])
    expectTs0ErrorIn(() => prog.call("viaMath", [bigNum]), ["FUEL_EXCEEDED"])
    expectTs0ErrorIn(() => prog.call("viaEq", [bigNum]), ["FUEL_EXCEEDED"])
    expectTs0ErrorIn(() => prog.call("viaArr", [bigNum]), ["FUEL_EXCEEDED"])
    expectTs0ErrorIn(
      () => prog.call("viaLastIndex", [bigNum]),
      ["FUEL_EXCEEDED"]
    )
  })

  it("rejects reads and writes of uninitialized switch bindings and resets on loop re-entry", () => {
    const prog = compile(`
      export function readSwitch(n: number) {
        switch (n) {
          case 0:
            const x = 1
          case 1:
            return x
        }
      }
      export function loopSwitch(items: number[]) {
        for (const n of items) {
          switch (n) {
            case 0:
              const x = 1
              break
            case 1:
              return x
          }
        }
      }
      export function loopClosures(callSecond: boolean) {
        let first = () => 0
        let second = () => 0
        for (const n of [0, 1]) {
          switch (n) {
            case 0:
              const x = 42
              first = () => x
              break
            case 1:
              second = () => x
              break
          }
        }
        return callSecond ? second() : first()
      }
      export function assignSwitch(n: number) {
        switch (n) {
          case 0:
            let x = 1
            break
          case 1:
            x = 2
            return x
        }
      }
      export function caseTestRead(n: number) {
        switch (n) {
          case 0:
            const x = 10
            break
          case x:
            return 99
        }
      }
    `)

    expect(prog.call("readSwitch", [0])).toBe(1)
    expectTs0ErrorIn(() => prog.call("readSwitch", [1]), ["TYPE_ERROR"])
    expect(prog.call("loopSwitch", [[0, 0]])).toBeUndefined()
    expectTs0ErrorIn(() => prog.call("loopSwitch", [[0, 1]]), ["TYPE_ERROR"])
    expect(prog.call("loopClosures", [false])).toBe(42)
    expectTs0ErrorIn(() => prog.call("loopClosures", [true]), ["TYPE_ERROR"])
    expect(prog.call("assignSwitch", [0])).toBeUndefined()
    expectTs0ErrorIn(() => prog.call("assignSwitch", [1]), ["TYPE_ERROR"])
    expect(prog.call("caseTestRead", [0])).toBeUndefined()
    expectTs0ErrorIn(() => prog.call("caseTestRead", [1]), ["TYPE_ERROR"])
  })

  it("meters string relational, equality, switch, sort, array search, and record lookup comparisons", () => {
    const prefix = "a".repeat(100_000)
    const iters = Array.from({ length: 1_000 }, () => "0").join(",")
    const prog = compile(
      `
      const A = "${prefix}1"
      const B = "${prefix}2"
      const ITERS = [${iters}]
      export function relCmp() {
        let hits = 0
        for (const _ of ITERS) {
          if (A < B) {
            hits = hits + 1
          }
        }
        return hits
      }
      export function strictEq() {
        let hits = 0
        for (const _ of ITERS) {
          if (A === B) {
            hits = hits + 1
          }
        }
        return hits
      }
      export function looseEq() {
        let hits = 0
        for (const _ of ITERS) {
          if (A == B) {
            hits = hits + 1
          }
        }
        return hits
      }
      export function switchEq() {
        let hits = 0
        for (const _ of ITERS) {
          switch (A) {
            case B:
              hits = hits + 1
          }
        }
        return hits
      }
      export function arrIncludes() {
        let hits = 0
        const xs = [A, B]
        for (const _ of ITERS) {
          if (xs.includes(B)) {
            hits = hits + 1
          }
        }
        return hits
      }
      export function arrIndexOf() {
        let hits = 0
        const xs = [A, B]
        for (const _ of ITERS) {
          hits = hits + xs.indexOf(B)
        }
        return hits
      }
      export function arrLastIndexOf() {
        let hits = 0
        const xs = [A, B]
        for (const _ of ITERS) {
          hits = hits + xs.lastIndexOf(B)
        }
        return hits
      }
      export function sortStrings() {
        return [B, A, B, A].toSorted().length
      }
      export function recordRead() {
        let hits = 0
        const r = { [A]: 1 }
        for (const _ of ITERS) {
          if (r[B] === 1) {
            hits = hits + 1
          }
        }
        return hits
      }
      export function hasOwnKey() {
        let hits = 0
        const r = { [A]: 1 }
        for (const _ of ITERS) {
          if (Object.hasOwn(r, B)) {
            hits = hits + 1
          }
        }
        return hits
      }
      export function shortCircuitUnequalLength() {
        let hits = 0
        for (const _ of [0, 1, 2, 3, 4]) {
          if ("a" === B) {
            hits = hits + 1
          }
        }
        return hits
      }
    `,
      {
        limits: {
          maxSourceLength: 262_144,
          maxFuel: 10_000,
          maxMemory: 524_288,
        },
      }
    )

    for (const fn of [
      "relCmp",
      "strictEq",
      "looseEq",
      "switchEq",
      "arrIncludes",
      "arrIndexOf",
      "arrLastIndexOf",
      "sortStrings",
      "recordRead",
      "hasOwnKey",
    ]) {
      expectTs0ErrorIn(() => prog.call(fn), ["FUEL_EXCEEDED"])
    }
    expect(prog.call("shortCircuitUnequalLength")).toBe(0)
  })

  it("reserves ingress array and object storage before recursing into children", () => {
    // Place an invalid sentinel (NaN) deep inside level 4 so if precharging
    // stops before level 4, MEMORY_LIMIT throws before touching deep nodes.
    let nestedArr: unknown[] = [Number.NaN]
    for (let d = 0; d < 9; d++) {
      const layer: unknown[] = Array.from({ length: 500 }, () => 1)
      layer.push(nestedArr)
      nestedArr = layer
    }

    let nestedObj: Record<string, unknown> = { bad: Number.NaN }
    for (let d = 0; d < 9; d++) {
      const layer: Record<string, unknown> = {}
      for (let i = 0; i < 400; i++) {
        layer[`k${i}`] = 1
      }
      layer["next"] = nestedObj
      nestedObj = layer
    }

    const prog = compile(
      `
      import { getArr, getObj } from "host"
      export function id(x: unknown) {
        return x
      }
      export function fromHostArr() {
        return getArr()
      }
      export function fromHostObj() {
        return getObj()
      }
    `,
      {
        imports: {
          host: {
            getArr: () => nestedArr as never,
            getObj: () => nestedObj as never,
          },
        },
        limits: { maxMemory: 1_000, maxFuel: 1_000_000 },
      }
    )

    expectTs0ErrorIn(
      () => prog.call("id", [nestedArr as never]),
      ["MEMORY_LIMIT"]
    )
    expectTs0ErrorIn(
      () => prog.call("id", [nestedObj as never]),
      ["MEMORY_LIMIT"]
    )
    expectTs0ErrorIn(() => prog.call("fromHostArr"), ["MEMORY_LIMIT"])
    expectTs0ErrorIn(() => prog.call("fromHostObj"), ["MEMORY_LIMIT"])
  })

  it("charges declared-function closures consistently across cold and warm calls", () => {
    const src = `
      function g() {
        return 1
      }
      export function f() {
        const x = g
        return x()
      }
      export function sameIdentity() {
        return g === g
      }
    `
    const tight = compile(src, { limits: { maxMemory: 2 } })
    expectTs0ErrorIn(() => tight.call("f"), ["MEMORY_LIMIT"])
    expectTs0ErrorIn(() => tight.call("f"), ["MEMORY_LIMIT"])

    const ok = compile(src, { limits: { maxMemory: 10 } })
    expect(ok.call("f")).toBe(1)
    expect(ok.call("f")).toBe(1)
    expect(ok.call("sameIdentity")).toBe(true)
  })

  it("drops empty template parts and meters temporary destructuring key buffers", () => {
    const emptyInterps = Array.from({ length: 500 }, () => '${""}').join("")
    const nonEmptyInterps = Array.from({ length: 500 }, () => '${"a"}').join("")
    const restProps = Array.from({ length: 100 }, (_, i) => `k${i} = 0`).join(
      ","
    )
    const emptyProg = compile(
      `
      export function emptyTpl(n: number): string {
        return n <= 0 ? "" : \`${emptyInterps}\${emptyTpl(n - 1)}\`
      }
      export function nonEmptyTpl(n: number): string {
        return n <= 0 ? "" : \`${nonEmptyInterps}\${nonEmptyTpl(n - 1)}\`
      }
    `,
      { limits: { maxMemory: 100, maxFuel: 1_000_000 } }
    )
    const restProg = compile(
      `
      export function recRest(n: number): number {
        if (n <= 0) {
          return 0
        }
        const { ${restProps}, next = recRest(n - 1), ...rest } = {}
        return next + Object.keys(rest).length
      }
    `,
      { limits: { maxMemory: 250, maxFuel: 1_000_000 } }
    )

    expect(emptyProg.call("emptyTpl", [10])).toBe("")
    expectTs0ErrorIn(
      () => emptyProg.call("nonEmptyTpl", [10]),
      ["MEMORY_LIMIT"]
    )
    expectTs0ErrorIn(() => restProg.call("recRest", [10]), ["MEMORY_LIMIT"])
  })
})
