import { describe, expect, it } from "vitest"
import { compile, type Arg, type Data } from "../src/index.js"

import { differentialCases } from "./helpers/differential-cases.js"
import {
  assertDeepStrictEqual,
  assertDifferentialParity,
  runNativeJsOracle,
} from "./helpers/differential.js"

describe("differential oracle parity against native JS", () => {
  it("01. arithmetic, operator precedence, unary ops, and typeof", () => {
    const { source, exportName, inputs } = differentialCases.compute
    assertDifferentialParity(source, exportName, inputs)
  })

  it("02. strict vs abstract equality and relational comparisons", () => {
    const src = `
      export function cmp(a: unknown, b: unknown) {
        return {
          strictEq: a === b,
          strictNeq: a !== b,
          looseEq: a == b,
          looseNeq: a != b,
          lt: String(a) < String(b),
          lte: String(a) <= String(b),
          gt: String(a) > String(b),
          gte: String(a) >= String(b),
        }
      }
    `
    assertDifferentialParity(src, "cmp", [
      [null, undefined as unknown as Data],
      [1, "1"],
      [0, false],
      ["", false],
      ["apple", "banana"],
      ["2", "10"],
    ])
  })

  it("03. logical short-circuiting (&&, ||, ??) verified via call trace", () => {
    const src = `
      import { trace } from "env"
      function probe(tag: string, val: unknown) {
        trace(tag)
        return val
      }
      export function logic(a: unknown, b: unknown) {
        const r1 = probe("a1", a) && probe("b1", b)
        const r2 = probe("a2", a) || probe("b2", b)
        const r3 = probe("a3", a) ?? probe("b3", b)
        return { r1, r2, r3 }
      }
    `
    let log: string[] = []
    const prog = compile(src, {
      imports: {
        env: {
          trace: (tag) => {
            log.push(String(tag))
            return tag
          },
        },
      },
    })

    const cases: readonly (readonly Data[])[] = [
      [false, "yes"],
      [0, "fallback"],
      [null, "hit"],
      ["", "empty"],
      [true, 42],
    ]

    for (const args of cases) {
      log = []
      const safeVal = prog.call("logic", args)
      const safeLog = [...log]

      let oracleLog: string[] = []
      const oracleVal = runNativeJsOracle(src, "logic", args, {
        env: {
          trace: (tag) => {
            oracleLog.push(String(tag))
            return tag
          },
        },
      })
      assertDeepStrictEqual(safeVal, oracleVal)
      assertDeepStrictEqual(safeLog, oracleLog)
    }
  })

  it("04. nested conditional expressions and template literals", () => {
    const src = `
      export function formatScore(name: string | null, score: number) {
        const label = score >= 90 ? "A" : score >= 75 ? "B" : score >= 50 ? "C" : "F"
        const who = name ? name : "anon"
        return \`\${who}: \${score} (\${label}) -> \${score > 0 ? \`+\${score}\` : "zero"}\`
      }
    `
    assertDifferentialParity(src, "formatScore", [
      ["Ada", 95],
      [null, 75],
      ["", 0],
      ["Bob", 49],
    ])
  })

  it("05. comprehensive string methods and indexing", () => {
    const { source, exportName, inputs } = differentialCases.strOps
    assertDifferentialParity(source, exportName, inputs)
  })

  it("06. array HOFs: map, filter, reduce, find, findIndex, some, every, flat", () => {
    const { source, exportName, inputs } = differentialCases.arrHofs
    assertDifferentialParity(source, exportName, inputs)
  })

  it("07. toSorted (default, numeric, string-length comparators, deterministic boolean fallback) and toReversed", () => {
    const { source, exportName, inputs } = differentialCases.sortOps
    assertDifferentialParity(source, exportName, inputs)

    // Inconsistent boolean comparator (a, b) => a > b has implementation-defined behavior in ECMA-262;
    // verify our merge sort produces a deterministic, cross-engine-invariant ascending sort.
    const boolProg = compile(`
      export function boolSort(nums: number[]) {
        return nums.toSorted((a, b) => a > b)
      }
    `)
    expect(boolProg.call("boolSort", [[3, 1, 4, 1, 5, 9, 2, 6]])).toEqual([
      1, 1, 2, 3, 4, 5, 6, 9,
    ])
  })

  it("08b. Array.from copies arrays and reads array-like objects", () => {
    const src = `
      export function from(a: unknown[], n: unknown) {
        return {
          copy: Array.from(a),
          mapped: Array.from(a, (x, i) => [x, i]),
          range: Array.from({ length: n }, (_, i) => i * 2),
          twoArgs: Array.from(a, (_, i, rest) => rest === undefined),
          holes: Array.from({ length: 2, 0: "a" }, (x) => x ?? "-"),
          none: Array.from({}),
        }
      }
    `
    assertDifferentialParity(src, "from", [
      [[1, 2, 3], 3],
      [[], 0],
      [["x"], 2.7],
      [["x"], -1],
      [["x"], "2"],
    ])
  })

  it("08. array slices, concat, join, at, includes, indexOf, Array.isArray", () => {
    const src = `
      export function arrUtils(a: unknown[], b: unknown[]) {
        return {
          isArr: [Array.isArray(a), Array.isArray("abc"), Array.isArray({})],
          sliced: a.slice(1, -1),
          concat: a.concat(b),
          joined: a.join("|"),
          atEnd: a.at(-1),
          hasTwo: a.includes(2),
          idxTwo: a.indexOf(2),
          lastTwo: a.lastIndexOf(2),
        }
      }
    `
    assertDifferentialParity(src, "arrUtils", [
      [
        [1, 2, 3, 2, 4],
        [5, 6],
      ],
      [[], ["x"]],
    ])
  })

  it("09. object helpers, spread, computed keys, shorthand, and JS key enumeration order", () => {
    const src = `
      export function objOrder(dynKey: string, extra: Record<string, unknown>) {
        const literal = { b: 1, "2": 2, a: 3, "0": 4 }
        const weird = { "10": "ten", "2": "two", x: 1, "0": "zero", "-1": "neg" }
        const spread = { ...literal, [dynKey]: 99, ...extra, a: 30 }
        const round = Object.fromEntries(Object.entries(spread))
        return {
          literal,
          literalKeys: Object.keys(literal),
          weird,
          weirdKeys: Object.keys(weird),
          spread,
          spreadKeys: Object.keys(spread),
          spreadVals: Object.values(spread),
          round,
          hasA: Object.hasOwn(spread, "a"),
          hasZ: Object.hasOwn(spread, "zzz"),
        }
      }
    `
    assertDifferentialParity(src, "objOrder", [
      ["1", { z: true, "5": "five" }],
      ["custom", { "0": 100 }],
    ])
  })

  it("10. exact Math and Number/global built-ins", () => {
    const src = `
      export function mathAndNumber(n: number) {
        return {
          abs: Math.abs(n),
          floor: Math.floor(n),
          ceil: Math.ceil(n),
          round: Math.round(n),
          trunc: Math.trunc(n),
          sign: Math.sign(n),
          min: Math.min(n, 5, -2),
          max: Math.max(n, 5, -2),
          isInt: Number.isInteger(n),
          isFin: Number.isFinite(n),
          isNan: Number.isNaN(n),
          pInt: Number.parseInt("42px", 10),
          pFloat: Number.parseFloat("3.14em"),
          gInt: parseInt("10", 16),
          gFin: isFinite("12"),
          gNan: isNaN("abc"),
          num: Number("7.5"),
          bool: Boolean(n),
          str: String(n),
        }
      }
    `
    assertDifferentialParity(src, "mathAndNumber", [[-3.7], [4], [0], [2.5]])
  })

  it("11. nested object/array destructuring with defaults, rest, and computed keys", () => {
    const src = `
      export function unpack(
        {
          user: { name = "guest", roles: [primary = "viewer", ...otherRoles] = [] } = {},
          meta: { ["x-tag"]: tag = "none", ...restMeta } = {},
        }: {
          user?: { name?: string; roles?: string[] }
          meta?: Record<string, unknown>
        },
        [first = 0, , third = 99, ...tail]: number[] = []
      ) {
        const { b = 2, ...restObj } = { a: 1, c: 3 }
        return {
          name,
          primary,
          otherRoles,
          tag,
          restMeta,
          first,
          third,
          tail,
          b,
          restObj,
        }
      }
    `
    assertDifferentialParity(src, "unpack", [
      [
        {
          user: { name: "Ada", roles: ["admin", "editor", "ops"] },
          meta: { "x-tag": "prod", region: "us", tier: 1 },
        },
        [10, 20, 30, 40, 50],
      ],
      [{}, [7]],
      [{ user: { roles: [] } }, undefined as unknown as Data],
    ])
  })

  it("12. optional chaining across property, computed index, method call, and call", () => {
    const src = `
      export function chains(
        input: {
          profile?: { name?: string; tags?: string[] }
          items?: { label: string }[]
          text?: string | null
        } | null,
        idxKey: string,
        maybeFn: boolean
      ) {
        const name = input?.profile?.name ?? "missing"
        const firstTag = input?.profile?.tags?.[0] ?? "untagged"
        const upperText = input?.text?.trim?.()?.toUpperCase() ?? "empty"
        const mapped = input?.items?.map((x) => x.label) ?? []
        const fn = maybeFn ? (n: number) => n * 10 : null
        const fnRes = fn?.(3) ?? -1
        const idxVal = input?.profile?.[idxKey] ?? "none"
        return { name, firstTag, upperText, mapped, fnRes, idxVal }
      }
    `
    assertDifferentialParity(src, "chains", [
      [
        {
          profile: { name: "Lin", tags: ["core", "vm"] },
          items: [{ label: "x" }, { label: "y" }],
          text: "  hello  ",
        },
        "name",
        true,
      ],
      [{ profile: {} }, "name", false],
      [null, "name", false],
    ])
  })

  it("13. optional chaining short-circuiting of trailing non-optional links", () => {
    const src = `
      export function shortCircuit(obj: { inner?: { items: string[] } } | null) {
        const count = obj?.inner.items.length
        return count ?? -1
      }
    `
    assertDifferentialParity(src, "shortCircuit", [
      [null],
      [{ inner: { items: ["a", "b", "c"] } }],
    ])
  })

  it("14. closures, currying, module consts, and block-scoped shadowing", () => {
    const src = `
      const SCALE = 10
      const { offset: BASE_OFFSET } = { offset: 5 }

      function makeAdder(delta: number) {
        const factor = SCALE
        return (x: number) => {
          const inner = x * factor + delta
          {
            const factor = 1
            return inner + factor + BASE_OFFSET
          }
        }
      }

      export function applyPipeline(xs: number[], delta: number) {
        const fn = makeAdder(delta)
        return xs.map((x) => fn(x))
      }
    `
    assertDifferentialParity(src, "applyPipeline", [
      [[1, 2, 3], 7],
      [[0, -1], 0],
    ])
  })

  it("15. recursion and mutual recursion", () => {
    const { source, exportName, inputs } = differentialCases.check
    assertDifferentialParity(source, exportName, inputs)
  })

  it("16. for...of over dense arrays with break, continue, destructuring, and non-array refusal", () => {
    const cleanSrc = `
      export function loopWork(
        pairs: [string, number][],
        matrix: number[][]
      ) {
        let sum = 0
        let kept: string[] = []
        for (const [label, val] of pairs) {
          if (val < 0) {
            continue
          }
          if (label === "STOP") {
            break
          }
          sum = sum + val
          kept = [...kept, label]
        }
        let innerSum = 0
        for (const row of matrix) {
          for (const n of row) {
            if (n === 0) {
              continue
            }
            innerSum = innerSum + n
          }
        }
        return { sum, kept, innerSum }
      }
    `
    assertDifferentialParity(cleanSrc, "loopWork", [
      [
        [
          ["a", 2],
          ["skip", -5],
          ["b", 3],
          ["STOP", 100],
          ["after", 50],
        ],
        [
          [1, 0, 2],
          [3, 4],
        ],
      ],
    ])

    const strLoopProg = compile(`
      export function iterateStr(s: string) {
        let count = 0
        for (const _ch of s) {
          count = count + 1
        }
        return count
      }
    `)
    expect(strLoopProg.call("iterateStr", ["a😀b"])).toBe(3)
  })

  it("17. switch with fallthrough, default placement, and break inside for...of", () => {
    const src = `
      export function switchFlow(items: number[]) {
        let out: string[] = []
        for (const item of items) {
          let tag = ""
          switch (item) {
            case 1:
            case 2:
              tag = "one-or-two"
              break
            default:
              tag = "default-fall"
            case 3:
              tag = tag + "+three"
              break
            case 4:
              return [...out, "early-4"]
          }
          out = [...out, tag]
        }
        return out
      }
    `
    assertDifferentialParity(src, "switchFlow", [
      [[1, 2, 3, 99, 5]],
      [[1, 4, 2]],
    ])
  })

  it("18. default parameters with undefined vs null and omitted trailing arguments", () => {
    const src = `
      export function defaults(
        a = 10,
        b = a * 2,
        { c = 5 }: { c?: number } = {}
      ) {
        return { a, b, c }
      }
    `
    assertDifferentialParity(src, "defaults", [
      [],
      [undefined as unknown as Data, undefined as unknown as Data],
      [3, undefined as unknown as Data, { c: undefined as unknown as Data }],
      [null as unknown as Data, 7, {}],
    ])
  })

  it("19. undefined object property omission consistency across literals, spreads, and returns", () => {
    const src = `
      export function cleanProps(flag: boolean) {
        const a = { x: 1, y: flag ? 2 : undefined, z: undefined }
        const b = { ...a, w: undefined, x: flag ? undefined : 9 }
        return {
          a,
          aKeys: Object.keys(a),
          b,
          bKeys: Object.keys(b),
        }
      }
    `
    assertDifferentialParity(src, "cleanProps", [[true], [false]])
  })

  it("20. export aliases and host import aliases", () => {
    const src = `
      import { combine as joinWith, scale as mul } from "helpers"
      function runInternal(items: number[], sep: string) {
        const scaled = items.map((n) => mul(n, 2))
        return joinWith(scaled, sep)
      }
      export { runInternal as execute }
    `
    const makeImports = () => ({
      helpers: {
        combine: (arr: Arg, sep: Arg) =>
          (arr as number[]).map(String).join(String(sep)),
        scale: (n: Arg, k: Arg) => Number(n) * Number(k),
      },
    })
    assertDifferentialParity(
      src,
      "execute",
      [
        [[1, 2, 3], "-"],
        [[], ","],
      ],
      makeImports
    )
  })

  it("21. real-world data pipeline: group, sort, paginate, and summarize records", () => {
    const { source, exportName, inputs } = differentialCases.queryReport
    assertDifferentialParity(source, exportName, inputs)
  })

  it("22. state machine reducer step(state, event) and tree flattening", () => {
    const src = `
      export function step(
        state: { status: string; value: number; history: string[] },
        event: { type: string; amount?: number }
      ) {
        switch (event.type) {
          case "INC": {
            const next = state.value + (event.amount ?? 1)
            return {
              status: next >= 10 ? "capped" : "active",
              value: next >= 10 ? 10 : next,
              history: [...state.history, "INC"],
            }
          }
          case "RESET":
            return {
              status: "idle",
              value: 0,
              history: [...state.history, "RESET"],
            }
          default:
            return state
        }
      }

      export function flattenTree(
        node: { label: string; children?: unknown[] }
      ): string[] {
        const childLabels = (node.children ?? [])
          .map((c) => flattenTree(c))
          .flat()
        return [node.label, ...childLabels]
      }
    `
    assertDifferentialParity(src, "step", [
      [
        { status: "idle", value: 2, history: [] },
        { type: "INC", amount: 5 },
      ],
      [
        { status: "active", value: 7, history: ["INC"] },
        { type: "INC", amount: 5 },
      ],
      [{ status: "capped", value: 10, history: ["INC"] }, { type: "RESET" }],
      [{ status: "idle", value: 0, history: ["RESET"] }, { type: "NOOP" }],
    ])

    assertDifferentialParity(src, "flattenTree", [
      [
        {
          label: "root",
          children: [
            { label: "a", children: [{ label: "a1" }, { label: "a2" }] },
            { label: "b" },
          ],
        },
      ],
    ])
  })

  it("23. live outer let captures and per-iteration for...of closures", () => {
    const src = `
      export function liveCapture(initial: number) {
        let count = initial
        const read = () => count
        const deep = () => () => read() + count
        const fn = deep()
        count = count + 10
        const after = count * 2
        const delayed = () => after + read()
        count = count + 5
        return [read(), fn(), delayed()]
      }

      export function loopClosures(xs: number[]) {
        let readers: (() => number)[] = []
        for (const x of xs) {
          readers = [...readers, () => x]
        }
        let mutReaders: (() => number)[] = []
        for (let x of xs) {
          const fn = () => x
          x = x * 10
          mutReaders = [...mutReaders, fn]
        }
        return {
          constVals: readers.map((f) => f()),
          letVals: mutReaders.map((f) => f()),
        }
      }
    `
    assertDifferentialParity(src, "liveCapture", [[1], [0], [-3]])
    assertDifferentialParity(src, "loopClosures", [[[1, 2, 3]], [[]]])
  })

  it("24. Unicode code point string spread and array destructuring", () => {
    const { source, exportName, inputs } = differentialCases.unicodeSpread
    assertDifferentialParity(source, exportName, inputs)
  })

  it("25. first-class builtin functions as values and array callbacks", () => {
    const src = `
      export function firstClassBuiltins(raw: string[], nums: number[], mixed: unknown[]) {
        const parsed = raw.map(Number)
        const truthy = mixed.filter(Boolean)
        const rounded = nums.map(Math.round)
        const arraysOnly = mixed.filter(Array.isArray)
        const obj = { toNum: Number, keys: Object.keys }
        return {
          parsed,
          truthy,
          rounded,
          arraysOnly,
          viaProp: obj.toNum("42"),
          viaKeys: obj.keys({ a: 1, b: 2 }),
          sameRef: Number === Number && Math.round === Math.round,
          included: [Number, String].includes(Number),
          idx: [String, Number].indexOf(Number),
          diffRef: Number === String,
          aliasInt: parseInt === Number.parseInt,
          aliasFloat: parseFloat === Number.parseFloat,
          aliasFloatInc: [parseFloat].includes(Number.parseFloat),
          aliasIntIdx: [parseInt].indexOf(Number.parseInt),
          distinctNaN: isNaN === Number.isNaN,
          distinctFin: isFinite === Number.isFinite,
        }
      }
    `
    assertDifferentialParity(src, "firstClassBuiltins", [
      [
        ["1", "2", "3.5"],
        [1.4, 2.6, -1.5],
        [0, 1, "", "ok", null, false, [7], { a: 1 }],
      ],
    ])
  })

  it("26. declared top-level function identity matches JS across ===, const refs, and arrays", () => {
    const src = `
      function g() {
        return 1
      }
      function h() {
        return 1
      }
      const saved = g

      export function fnIdentity() {
        const a = () => 1
        const b = () => 1
        return {
          sameDecl: g === g,
          sameConst: saved === g,
          incDecl: [g].includes(g),
          idxDecl: [g].indexOf(g),
          incConst: [saved].includes(g),
          diffDecl: g === h,
          diffArrow: a === b,
        }
      }
    `
    assertDifferentialParity(src, "fnIdentity", [[]])
  })

  it("27. top-level destructuring defaults reference earlier pattern bindings", () => {
    const src = `
      const [a, b = a] = [1]
      const { x, [x]: y, z = y + 1 } = { x: "k", k: 10 }

      export function topPatternDefaults() {
        return [a, b, x, y, z]
      }
    `
    assertDifferentialParity(src, "topPatternDefaults", [[]])
  })

  it("28. Array.prototype.lastIndexOf distinguishes omitted vs explicit undefined offset", () => {
    const { source, exportName, inputs } = differentialCases.lastIdxChecks
    assertDifferentialParity(source, exportName, inputs)
  })

  it("29. Array.prototype.{includes,indexOf,lastIndexOf} match JS edge cases", () => {
    const src = `
      export function arraySearchEdgeCases() {
        const xs = [NaN, -0, 1, 2, 1]
        const empty: unknown[] = []
        return {
          incNaN: xs.includes(NaN),
          incZero: xs.includes(0),
          incNeg1: [1, 2, 3].includes(2, -1),
          incNeg2: [1, 2, 3].includes(2, -2),
          incInf: [1, 2, 3].includes(2, Infinity),
          incNegInf: [1, 2, 3].includes(1, -Infinity),
          incEmpty: empty.includes(undefined),
          idxNaN: xs.indexOf(NaN),
          idxZero: xs.indexOf(0),
          idxNeg: [1, 2, 1].indexOf(1, -1),
          idxOob: [1, 2, 1].indexOf(1, 5),
          lastNaN: xs.lastIndexOf(NaN),
          lastZero: xs.lastIndexOf(0),
          lastNegInf: [1, 2, 1].lastIndexOf(1, -Infinity),
          lastInf: [1, 2, 1].lastIndexOf(1, Infinity),
          lastEmpty: empty.lastIndexOf(undefined),
          offsets: [NaN, 1.9, -1.9, "3", "-2", "abc"].map(from => [
            xs.includes(2, from),
            xs.indexOf(1, from),
            xs.lastIndexOf(1, from),
          ]),
        }
      }
    `
    assertDifferentialParity(src, "arraySearchEdgeCases", [[]])
  })

  it("30. division after keyword-named properties and contextual `of` matches JS", () => {
    const src = `
      export function divAfterKeywords(of: number) {
        const r = { return: 6, typeof: 8, of: 10 }
        let loopSum = 0
        for (const v of [of / 2, r.of / 5]) {
          loopSum = loopSum + v
        }
        return {
          dotReturn: r.return / 2,
          optReturn: r?.return / 2,
          dotTypeof: r.typeof / 2,
          dotOf: r.of / 2,
          paramOf: of / 2,
          loopSum,
        }
      }
    `
    assertDifferentialParity(src, "divAfterKeywords", [[10]])
  })

  it("31. Number, Boolean and String toString and toFixed match JS", () => {
    const src = `
      export function numberMethods(n: number, b: boolean, s: string) {
        return {
          fixed: n.toFixed(2),
          fixed0: n.toFixed(),
          fixedUndef: n.toFixed(undefined),
          fixedStr: n.toFixed("3" as unknown as number),
          halfway: (1.005).toFixed(2),
          literal: 12.234234.toFixed(2),
          big: (1e21).toFixed(2),
          neg: (-1.5).toFixed(0),
          nan: (0 / 0).toFixed(2),
          str: n.toString(),
          hex: (255).toString(16),
          bin: (-10).toString(2),
          base36: (123456789).toString(36),
          radixInf: (1 / 0).toString(2),
          optional: (n as number | undefined)?.toFixed(1),
          bool: b.toString(),
          self: s.toString(),
          constant: Math.PI.toFixed(4),
        }
      }
    `
    assertDifferentialParity(src, "numberMethods", [
      [3.14159, true, "x"],
      [-0, false, ""],
      [1234.5678, true, "abc"],
    ])
  })

  it("32. String replace and replaceAll with a string search match JS", () => {
    const src = `
      export function replaceOps(s: string) {
        return {
          first: s.replace("a", "o"),
          all: s.replaceAll("a", "o"),
          missing: s.replaceAll("zz", "y"),
          empty: s.replace("", "-"),
          emptyAll: s.replaceAll("", "-"),
          overlap: "aaaaa".replaceAll("aa", "b"),
          dollars: s.replace("n", "[$&|$\`|$'|$$|$1|$01|$<x>|$]"),
          dollarsAll: s.replaceAll("n", "<$&$'>"),
          fn: s.replaceAll("a", (m: string, i: number, whole: string) => m.toUpperCase() + i + whole.length),
          fnDollar: s.replace("b", () => "$&"),
          fnNumber: s.replace("b", () => 42 as unknown as string),
          numSearch: "a1b1".replaceAll(1 as unknown as string, "-"),
          undefSearch: "undefined!".replace(undefined as unknown as string, "x"),
          undefValue: s.replace("b", undefined as unknown as string),
          amp: s.replace("a", "&"),
          ampAll: s.replaceAll("a", "&"),
          quote: s.replace("a", "'"),
          quoteAll: s.replaceAll("a", "'"),
          tick: s.replace("a", "\`"),
          tickAll: s.replaceAll("a", "\`"),
          escaped: s.replace("a", "$$&$$'$$\`"),
          escapedAll: s.replaceAll("a", "$$&$$"),
          mixed: s.replace("n", "&$&'$'\`$\`&"),
          mixedAll: s.replaceAll("a", "'$&\`$'&$$"),
        }
      }
    `
    assertDifferentialParity(src, "replaceOps", [["banana"], [""], ["nab"]])
  })

  it("33. flatMap, findLast, findLastIndex, with and toSpliced match JS", () => {
    const src = `
      export function arrayOps(xs: number[]) {
        return {
          flatMap: xs.flatMap((x, i) => (x > 1 ? [x, [i]] : x)),
          findLast: xs.findLast((x) => x < 3),
          findLastIndex: xs.findLastIndex((x) => x < 3),
          noneIndex: xs.findLastIndex((x) => x > 99),
          withLast: xs.length > 0 ? xs.with(-1, 9) : [],
          withFirst: xs.length > 0 ? xs.with("0" as unknown as number, 7) : [],
          spliceNone: xs.toSpliced(),
          spliceStart: xs.toSpliced(1),
          spliceUndef: xs.toSpliced(1, undefined),
          spliceNeg: xs.toSpliced(-2, 1, 7, 8),
          spliceBig: xs.toSpliced(1, 99),
          spliceInsert: xs.toSpliced(0, 0, 5),
          original: xs,
        }
      }
    `
    assertDifferentialParity(src, "arrayOps", [[[1, 2, 3]], [[]], [[5, 0]]])
  })

  it("34. for...of over strings iterates code points like JS", () => {
    const src = `
      export function chars(s: string) {
        let out: string[] = []
        for (const ch of s) {
          out = [...out, ch]
        }
        return out
      }
    `
    assertDifferentialParity(src, "chars", [["a😀b"], [""], ["\ud800x"]])
  })

  it("35. Math functions and number constants match JS", () => {
    const src = `
      export function math(x: number) {
        return {
          sqrt: Math.sqrt(x),
          pow: Math.pow(x, 0.5),
          powNeg: Math.pow(-x, 3),
          exp: Math.exp(1),
          log: Math.log(x),
          log2: Math.log2(x),
          log10: Math.log10(x),
          sin: Math.sin(0),
          cos: Math.cos(0),
          atan2: Math.atan2(x, -x),
          circle: 2 * Math.PI * x,
          e: Math.E,
          max: Number.MAX_SAFE_INTEGER,
          min: Number.MIN_SAFE_INTEGER,
          eps: Number.EPSILON,
          safe: Number.isSafeInteger(x),
          unsafe: Number.isSafeInteger(Number.MAX_SAFE_INTEGER + 1),
          safeStr: Number.isSafeInteger("1" as unknown as number),
          sqrtStr: Math.sqrt("16" as unknown as number),
        }
      }
    `
    assertDifferentialParity(src, "math", [[16], [0.5], [1000]])
  })

  it("36. compound assignment, ++ and -- match JS coercion", () => {
    const src = `
      export function compound(x: number, s: string, z: unknown) {
        let a = x
        a += 2
        a -= 1
        a *= 3
        a /= 2
        a %= 5
        a **= 2
        let b = s
        b += x
        b += "!"
        let c: unknown = s
        c++
        let d: unknown = z
        d ??= "set"
        let e: unknown = z
        e ||= 7
        e &&= "and"
        let i = x
        i++
        ++i
        i--
        --i
        i--
        return { a, b, c, d, e, i }
      }
    `
    assertDifferentialParity(src, "compound", [
      [7, "4", null],
      [-3, "", 0],
      [0.5, "2.5", "kept"],
    ])
  })

  it("37. ** is right-associative and binds tighter than *", () => {
    const src = `
      export function pow(x: number) {
        return [2 ** 3 ** 2, (2 ** 3) ** 2, 2 * x ** 2, (-x) ** 3, x ** -1, x ** 0.5]
      }
    `
    assertDifferentialParity(src, "pow", [[4], [0.25], [9]])
  })

  it("38. while and for (;;) loops with break and continue match JS", () => {
    const src = `
      export function loops(xs: number[], limit: number) {
        let sum = 0
        let i = 0
        while (i < xs.length) {
          i++
          if (xs[i - 1] < 0) {
            continue
          }
          if (sum > limit) {
            break
          }
          sum += xs[i - 1]
        }
        let pairs: string[] = []
        for (let a = 0, b = xs.length - 1; a < b; a++, b--) {
          pairs = [...pairs, xs[a] + ":" + xs[b]]
        }
        let n = 0
        for (;;) {
          n += 2
          if (n >= 7) {
            break
          }
        }
        let k = 10
        for (k = 0; k < 3; k++) {}
        return { sum, i, pairs, n, k }
      }
    `
    assertDifferentialParity(src, "loops", [
      [[1, -2, 3, 4, 5], 5],
      [[], 0],
      [[9], 100],
    ])
  })

  it("39. closures see one binding per for (let ...) iteration, as in JS", () => {
    const src = `
      export function closures(n: number) {
        let fs: (() => number)[] = []
        for (let i = 0; i < n; i++) {
          fs = [...fs, () => i]
          i += 1
        }
        let gs: (() => number)[] = []
        for (let i = 0, f = () => i; i < 2; i++) {
          gs = [...gs, f, () => i]
        }
        let hs: (() => number)[] = []
        let j = 0
        while (j < 3) {
          const k = j
          hs = [...hs, () => k + j]
          j++
        }
        return [fs.map((f) => f()), gs.map((g) => g()), hs.map((h) => h())]
      }
    `
    assertDifferentialParity(src, "closures", [[5], [0]])
  })

  it("40. spread arguments match JS", () => {
    const src = `
      function three(a: unknown, b?: unknown, c?: unknown) {
        return [a, b, c]
      }
      export function spread(xs: number[], s: string) {
        return {
          max: Math.max(0, ...xs),
          min: Math.min(0, ...xs, -1),
          mixed: three(1, ...xs).join("|"),
          str: three(...s).join("|"),
          empty: three(...[], 9).join("|"),
          builtin: Math.max(-1, ...xs.map((x) => x * 2)),
        }
      }
    `
    assertDifferentialParity(src, "spread", [
      [[3, 1, 2], "ab"],
      [[], "😀x"],
    ])
  })

  it("41. arrow return types are erased", () => {
    const src = `
      type Pair = { a: number; b: string }
      export function typed(x: number) {
        const pair = (n: number): Pair => ({ a: n, b: String(n) })
        const isText = (v: unknown): v is string => typeof v === "string"
        const list = (n: number): Array<number> => [n, n + 1]
        return [pair(x), isText("s"), isText(x), list(x)]
      }
    `
    assertDifferentialParity(src, "typed", [[2]])
  })

  it("42. implicit conversions of scalars and explicit conversions match JS", () => {
    const src = `
      export function convert(n: number, s: string, b: boolean, r: unknown, xs: number[]) {
        return [
          n + s, s + b, b + n, \`\${n}|\${s}|\${b}\`, s * n, -s, +b, n / (s || 1), s - b,
          String(r), Number.isNaN(Number(r)), xs.join("-"), String(xs), [r, null].join(),
          String(null) + String(undefined),
        ]
      }
    `
    assertDifferentialParity(src, "convert", [
      [2, "3", true, { a: 1 }, [1, 2]],
      [-0.5, "", false, null, []],
      [7, "4.5", true, "text", [3]],
    ])
  })
})
