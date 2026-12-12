import { describe, expect, it } from "vitest"
import type {
  BoundChainLink,
  BoundExpr,
  BoundFn,
  BoundModule,
  BoundParam,
  BoundStmt,
  CaptureSource,
} from "../src/ast.js"
import { createBudget, type Budget } from "../src/budget.js"
import { resolveLimits, Ts0Error, type Limits } from "../src/errors.js"
import { callBuiltin, callMethod } from "../src/intrinsics.js"
import {
  isVMArray,
  isVMClosure,
  isVMRecord,
  makeArray,
  makeClosure,
  makeRecord,
  vmGetIndex,
  vmGetProp,
  vmLooseEquals,
  vmRecordKeys,
  vmToNumber,
  vmToString,
  vmTypeof,
  type VMArray,
  type VMRecord,
  type VMValue,
} from "../src/value.js"
import { evalModuleConsts, runBoundFn, type HostCallFn } from "../src/vm.js"

// ---------------------------------------------------------------------------
// Bound AST fixture builders
// ---------------------------------------------------------------------------

const lit = (
  value: string | number | boolean | null | undefined
): BoundExpr => ({
  kind: "lit",
  value,
  offset: 0,
})
const local = (slot: number): BoundExpr => ({
  kind: "slot",
  loc: { kind: "local", slot },
  offset: 0,
})
const capture = (slot: number): BoundExpr => ({
  kind: "slot",
  loc: { kind: "capture", slot },
  offset: 0,
})
const constRef = (slot: number): BoundExpr => ({
  kind: "slot",
  loc: { kind: "const", slot },
  offset: 0,
})
const arrayOf = (...values: BoundExpr[]): BoundExpr => ({
  kind: "array",
  elems: values.map((value) => ({ kind: "elem", value, offset: 0 })),
  offset: 0,
})
const objectOf = (props: Record<string, BoundExpr>): BoundExpr => ({
  kind: "object",
  props: Object.entries(props).map(([key, value]) => ({
    kind: "prop",
    key,
    computed: false,
    value,
    offset: 0,
  })),
  offset: 0,
})
const bin = (
  op: Extract<BoundExpr, { kind: "binary" }>["op"],
  left: BoundExpr,
  right: BoundExpr
): BoundExpr => ({ kind: "binary", op, left, right, offset: 0 })
const closure = (fnId: number): BoundExpr => ({
  kind: "closure",
  fnId,
  offset: 0,
})
const callImport = (importIndex: number, ...args: BoundExpr[]): BoundExpr => ({
  kind: "callImport",
  importIndex,
  args,
  offset: 0,
})
const chain = (base: BoundExpr, ...links: BoundChainLink[]): BoundExpr => ({
  kind: "chain",
  base,
  links,
  offset: 0,
})
const member = (prop: string, optional = false): BoundChainLink => ({
  kind: "member",
  prop,
  optional,
  offset: 0,
})
const index = (key: BoundExpr, optional = false): BoundChainLink => ({
  kind: "index",
  key,
  optional,
  offset: 0,
})
const call = (args: BoundExpr[], optional = false): BoundChainLink => ({
  kind: "call",
  args,
  optional,
  offset: 0,
})

const idParam = (slot: number): BoundParam => ({ kind: "id", slot, offset: 0 })
const letSlot = (slot: number, init: BoundExpr): BoundStmt => ({
  kind: "bindParam",
  param: idParam(slot),
  init,
  offset: 0,
})
const assign = (slot: number, value: BoundExpr): BoundStmt => ({
  kind: "assignSlot",
  slot,
  value,
  offset: 0,
})
const ret = (value?: BoundExpr): BoundStmt =>
  value === undefined
    ? { kind: "return", offset: 0 }
    : { kind: "return", value, offset: 0 }
const ifStmt = (test: BoundExpr, then: BoundStmt[]): BoundStmt => ({
  kind: "if",
  test,
  then,
  offset: 0,
})
const forOf = (
  slot: number,
  iterable: BoundExpr,
  body: BoundStmt[]
): BoundStmt => ({
  kind: "forOf",
  param: idParam(slot),
  iterable,
  body,
  offset: 0,
})
const brk: BoundStmt = { kind: "break", offset: 0 }
const cont: BoundStmt = { kind: "continue", offset: 0 }

function fn(
  id: number,
  params: BoundParam[],
  slotCount: number,
  body: BoundStmt[],
  captures: CaptureSource[] = []
): BoundFn {
  return {
    id,
    name: `f${id}`,
    params,
    slotCount,
    captures,
    stackHeight: 1,
    body,
    offset: 0,
  }
}

function mod(
  functions: BoundFn[],
  extra: Partial<BoundModule> = {}
): BoundModule {
  return {
    imports: [],
    exports: [],
    exportFnIds: new Map(),
    constSlotCount: 0,
    consts: [],
    functions,
    ...extra,
  }
}

const noHost: HostCallFn = () => {
  throw new Error("unexpected host call")
}

function budgetOf(limits: Limits = {}): Budget {
  return createBudget(resolveLimits(limits))
}

function run(
  m: BoundModule,
  args: VMValue[] = [],
  opts: { budget?: Budget; host?: HostCallFn; consts?: readonly VMValue[] } = {}
): VMValue {
  const budget = opts.budget ?? budgetOf()
  return runBoundFn(
    "",
    m,
    opts.consts ?? [],
    0,
    args,
    opts.host ?? noHost,
    budget
  )
}

function codeOf(thunk: () => unknown): string {
  try {
    thunk()
  } catch (e) {
    if (e instanceof Ts0Error) {
      return e.code
    }
    throw e
  }
  return "NO_ERROR"
}

function toJS(v: VMValue): unknown {
  if (isVMArray(v)) {
    return v.elements.map(toJS)
  }
  if (isVMRecord(v)) {
    return Object.fromEntries(v.keys.map((k) => [k, toJS(v.get(k))]))
  }
  if (isVMClosure(v)) {
    return `<fn ${v.fnId}>`
  }
  return v
}

/** Counts host calls so tests can prove arguments were not evaluated. */
function countingHost(): { host: HostCallFn; calls: () => number } {
  let n = 0
  return {
    host: (_i, args) => {
      n += 1
      return args[0]
    },
    calls: () => n,
  }
}

// ---------------------------------------------------------------------------
// Budget
// ---------------------------------------------------------------------------

describe("budget", () => {
  it("meters fuel, memory, strings and stack", () => {
    const b = budgetOf({ maxFuel: 10, maxMemory: 20 })
    b.chargeFuel()
    b.chargeFuel(9)
    expect(b.fuelLeft).toBe(0)
    expect(b.fuelUsed).toBe(b.maxFuel)
    expect(codeOf(() => b.chargeFuel())).toBe("FUEL_EXCEEDED")

    b.reserveString(0)
    expect(b.memoryLeft).toBe(19)
    expect(codeOf(() => b.chargeMemory(-1))).toBe("MEMORY_LIMIT")
    expect(codeOf(() => b.reserveString(Number.POSITIVE_INFINITY))).toBe(
      "MEMORY_LIMIT"
    )
    expect(codeOf(() => b.reserveString(20))).toBe("MEMORY_LIMIT")
    expect(b.memoryLeft).toBe(19)

    b.chargeMemory(7)
    b.releaseMemory(6)
    b.chargeMemory(1)
    expect(b.memoryLeft).toBe(17)
    expect(b.peakMemory).toBe(8)

    b.enterStack(200)
    expect(codeOf(() => b.enterStack(100))).toBe("STACK_OVERFLOW")
    b.leaveStack(200)
    b.enterStack(256)
    b.leaveStack(256)
    expect(b.stackLeft).toBe(256)
  })
})

// ---------------------------------------------------------------------------
// Value model
// ---------------------------------------------------------------------------

describe("value model", () => {
  it("keeps arrays, records and closures disjoint and sealed", () => {
    const b = budgetOf()
    const arr = makeArray([1, "a"], b)
    const rec = makeRecord([["a", 1]], b)
    const fnv = makeClosure(3, [{ value: arr, initialized: true }])
    expect([isVMArray(arr), isVMRecord(arr), isVMClosure(arr)]).toEqual([
      true,
      false,
      false,
    ])
    expect([isVMArray(rec), isVMRecord(rec), isVMClosure(rec)]).toEqual([
      false,
      true,
      false,
    ])
    expect([isVMArray(fnv), isVMRecord(fnv), isVMClosure(fnv)]).toEqual([
      false,
      false,
      true,
    ])
    expect(isVMArray([1, 2])).toBe(false)
    expect(isVMRecord({ a: 1 })).toBe(false)
    expect(Object.isFrozen(arr)).toBe(true)
    expect(Object.isFrozen(arr.elements)).toBe(true)
    expect(Object.isFrozen(fnv.captures)).toBe(true)
    expect(Object.keys(rec)).toEqual([])
    expect(vmTypeof(fnv)).toBe("function")
    expect(vmTypeof(arr)).toBe("object")
    expect(vmTypeof(rec)).toBe("object")
    expect(vmTypeof(null)).toBe("object")
    expect(vmTypeof(undefined)).toBe("undefined")
    const Ctor = (
      arr as unknown as { constructor: new (...a: unknown[]) => unknown }
    ).constructor
    expect(() => new Ctor(Symbol("forged"), [], 1, 1)).toThrow(Ts0Error)
  })

  it("orders record keys like ECMA-262 and dedupes", () => {
    const b = budgetOf()
    const rec = makeRecord(
      [
        ["b", 1],
        ["2", 2],
        ["a", 3],
        ["0", 4],
      ],
      b
    )
    expect(vmRecordKeys(rec)).toEqual(["0", "2", "b", "a"])
    expect(Object.keys({ b: 1, "2": 2, a: 3, "0": 4 })).toEqual([
      "0",
      "2",
      "b",
      "a",
    ])

    const dup = makeRecord(
      [
        ["x", 1],
        ["y", 2],
        ["x", 3],
        ["01", 4],
        ["10", 5],
        ["4294967295", 6],
        ["4294967294", 7],
      ],
      b
    )
    const jsDup: Record<string, number> = { x: 1, y: 2 }
    jsDup.x = 3
    Object.assign(jsDup, { "01": 4, "10": 5, "4294967295": 6, "4294967294": 7 })
    expect(vmRecordKeys(dup)).toEqual(Object.keys(jsDup))
    expect(dup.get("x")).toBe(3)
  })

  it("rejects __proto__ but allows prototype-ish names as plain keys", () => {
    const b = budgetOf()
    expect(codeOf(() => makeRecord([["__proto__", 1]], b))).toBe("RESERVED_KEY")
    const rec = makeRecord(
      [
        ["constructor", 1],
        ["toString", 2],
        ["hasOwnProperty", 3],
      ],
      b
    )
    expect(toJS(rec)).toEqual({
      constructor: 1,
      toString: 2,
      hasOwnProperty: 3,
    })
    const empty = makeRecord([], b)
    expect(vmGetProp(empty, "toString", b)).toBeUndefined()
    expect(vmGetProp(empty, "constructor", b)).toBeUndefined()
    expect(vmGetProp(empty, "__proto__", b)).toBeUndefined()
    expect(vmGetProp(makeArray([], b), "__proto__", b)).toBeUndefined()
  })

  it("computes tree size and depth by construction", () => {
    const b = budgetOf({ maxMemory: 1000 })
    const inner = makeArray(["abc", 1], b)
    expect(inner.treeSize).toBe(1 + 4 + 1)
    expect(inner.depth).toBe(1)
    const outer = makeArray([inner, inner], b)
    expect(outer.treeSize).toBe(1 + 6 + 6)
    expect(outer.depth).toBe(2)
    const rec = makeRecord([["k", inner]], b)
    expect(rec.treeSize).toBe(1 + (1 + 1 + 6))
    expect(rec.depth).toBe(2)
    expect(makeArray([], b).depth).toBe(1)
  })

  it("reads properties and indexes without prototype access", () => {
    const b = budgetOf()
    const arr = makeArray(["x", "y"], b)
    expect(vmGetProp("abc", "length", b)).toBe(3)
    expect(vmGetProp("abc", "1", b)).toBe("b")
    expect(vmGetIndex("abc", 5, b)).toBeUndefined()
    expect(vmGetIndex(arr, 1, b)).toBe("y")
    expect(vmGetIndex(arr, "length", b)).toBe(2)
    expect(vmGetIndex(arr, 1.5, b)).toBeUndefined()
    expect(codeOf(() => vmGetProp(null, "a", b))).toBe("TYPE_ERROR")
    expect(codeOf(() => vmGetIndex(undefined, 0, b))).toBe("TYPE_ERROR")
  })

  it("converts like JS", () => {
    const b = budgetOf()
    const nested = makeArray(
      [1, makeArray([2, null, undefined], b), makeRecord([], b)],
      b
    )
    expect(vmToString(nested, b)).toBe(String([1, [2, null, undefined], {}]))
    expect(vmToNumber(makeArray([], b))).toBe(0)
    expect(vmToNumber(makeArray([" 7 "], b))).toBe(7)
    expect(vmToNumber(makeArray([1, 2], b))).toBeNaN()
    expect(vmLooseEquals(null, undefined, b)).toBe(true)
    expect(vmLooseEquals("1", 1, b)).toBe(true)
    expect(vmLooseEquals(makeArray([], b), "", b)).toBe(true)
    expect(vmLooseEquals(makeArray([], b), false, b)).toBe(true)
    expect(vmLooseEquals(0, null, b)).toBe(false)
    expect(codeOf(() => vmToString(makeClosure(0, []), b))).toBe("TYPE_ERROR")
  })
})

// ---------------------------------------------------------------------------
// Intrinsics
// ---------------------------------------------------------------------------

describe("intrinsics", () => {
  const noInvoke = () => {
    throw new Error("unexpected invoke")
  }

  it.each([
    [32, 0, 4, 36],
    [32, 1, 5, 37],
    [32, 32, 6, 6],
    [32, 33, 7, 5],
    [32, 8, 15, 20],
  ])("precharges searches of length %i/%i", (n, m, searchFuel, splitFuel) => {
    for (const method of ["includes", "indexOf", "lastIndexOf", "split"]) {
      const b = budgetOf()
      callMethod("a".repeat(n), method, ["a".repeat(m)], b, noInvoke)
      expect(b.fuelUsed, method).toBe(
        method === "split" ? splitFuel : searchFuel
      )
    }
  })

  it.each([43_000, 348_000])(
    "refuses adversarial searches before native work (%i)",
    (n) => {
      for (const method of ["includes", "indexOf", "lastIndexOf", "split"]) {
        const b = budgetOf({ maxFuel: 1_000_000, maxMemory: 524_288 })
        const needle = "a".repeat(Math.floor(n / 4) - 1) + "b"
        expect(
          codeOf(() => callMethod("a".repeat(n), method, [needle], b, noInvoke))
        ).toBe("FUEL_EXCEEDED")
      }
    }
  )

  it("enforces memory on case-expanding toUpperCase", () => {
    const b = budgetOf({ maxMemory: 1000 })
    const s = callMethod("ﬃ", "repeat", [500], b, noInvoke) as string
    expect(s.length).toBe(500)
    expect(codeOf(() => callMethod(s, "toUpperCase", [], b, noInvoke))).toBe(
      "MEMORY_LIMIT"
    )
  })

  it("bounds repeat, padStart and split before allocating", () => {
    const b = budgetOf({ maxMemory: 1000 })
    expect(codeOf(() => callMethod("ab", "repeat", [1e9], b, noInvoke))).toBe(
      "MEMORY_LIMIT"
    )
    expect(codeOf(() => callMethod("ab", "repeat", [-1], b, noInvoke))).toBe(
      "RANGE_ERROR"
    )
    expect(
      codeOf(() => callMethod("x", "padStart", [2 ** 40], b, noInvoke))
    ).toBe("MEMORY_LIMIT")
    expect(callMethod("7", "padStart", [3, "0"], b, noInvoke)).toBe("007")
    const parts = callMethod("a,b,,c", "split", [","], b, noInvoke) as VMArray
    expect(toJS(parts)).toEqual(["a", "b", "", "c"])
  })

  it("bounds Array.from by memory before reading elements", () => {
    const b = budgetOf({ maxMemory: 1000 })
    const huge = makeRecord([["length", 2 ** 40]], b)
    expect(codeOf(() => callBuiltin("Array.from", [huge], b, noInvoke))).toBe(
      "MEMORY_LIMIT"
    )
    expect(codeOf(() => callBuiltin("Array.from", ["ab"], b, noInvoke))).toBe(
      "TYPE_ERROR"
    )
  })

  it("rejects non-allowlisted methods", () => {
    const b = budgetOf()
    expect(codeOf(() => callMethod("a", "match", [], b, noInvoke))).toBe(
      "DISALLOWED_METHOD"
    )
    expect(
      codeOf(() => callMethod(makeArray([], b), "push", [], b, noInvoke))
    ).toBe("DISALLOWED_METHOD")
  })
})

// ---------------------------------------------------------------------------
// VM
// ---------------------------------------------------------------------------

describe("vm", () => {
  it("stops a DAG bomb (x = [x, x]) before it escapes", () => {
    // let x = [1]; for (const _ of [0 x40]) { x = [x, x] } return x
    const steps = arrayOf(...Array.from({ length: 40 }, () => lit(0)))
    const m = mod([
      fn(0, [], 2, [
        letSlot(0, arrayOf(lit(1))),
        forOf(1, steps, [assign(0, arrayOf(local(0), local(0)))]),
        ret(local(0)),
      ]),
    ])
    const budget = budgetOf()
    expect(codeOf(() => run(m, [], { budget }))).toBe("MEMORY_LIMIT")
    expect(budget.memoryLeft).toBeGreaterThan(0)
    expect(budget.stackLeft).toBe(256)
  })

  it("stops deep nesting (x = [x]) with DEPTH_LIMIT", () => {
    const steps = arrayOf(...Array.from({ length: 60 }, () => lit(0)))
    const m = mod([
      fn(0, [], 2, [
        letSlot(0, arrayOf()),
        forOf(1, steps, [assign(0, arrayOf(local(0)))]),
        ret(local(0)),
      ]),
    ])
    expect(codeOf(() => run(m))).toBe("DEPTH_LIMIT")
  })

  it("sorts deterministically with a boolean comparator", () => {
    // [5, 1, 4, 1, 3, 9, 2].toSorted((a, b) => a > b)
    const cmp = fn(1, [idParam(0), idParam(1)], 2, [
      ret(bin(">", local(0), local(1))),
    ])
    const m = mod([
      fn(0, [], 0, [
        ret(
          chain(
            arrayOf(lit(5), lit(1), lit(4), lit(1), lit(3), lit(9), lit(2)),
            member("toSorted"),
            call([closure(1)])
          )
        ),
      ]),
      cmp,
    ])
    expect(toJS(run(m))).toEqual([1, 1, 2, 3, 4, 5, 9])
  })

  it("sorts stably and uses JS default ordering", () => {
    // records sorted by .k keep insertion order among equals
    const byK = fn(1, [idParam(0), idParam(1)], 2, [
      ret(bin("-", chain(local(0), member("k")), chain(local(1), member("k")))),
    ])
    const rec = (k: number, id: string) => objectOf({ k: lit(k), id: lit(id) })
    const m = mod([
      fn(0, [], 0, [
        ret(
          chain(
            arrayOf(rec(2, "a"), rec(1, "b"), rec(2, "c"), rec(1, "d")),
            member("toSorted"),
            call([closure(1)])
          )
        ),
      ]),
      byK,
    ])
    const ids = (toJS(run(m)) as { id: string }[]).map((r) => r.id)
    expect(ids).toEqual(["b", "d", "a", "c"])

    const dflt = mod([
      fn(0, [], 0, [
        ret(
          chain(
            arrayOf(lit(10), lit(9), lit(undefined), lit(1), lit(2)),
            member("toSorted"),
            call([])
          )
        ),
      ]),
    ])
    expect(toJS(run(dflt))).toEqual([10, 9, undefined, 1, 2].sort())
  })

  it("enforces memory for \\uFB03.repeat(N).toUpperCase() inside the VM", () => {
    const m = mod([
      fn(0, [idParam(0)], 1, [
        ret(
          chain(
            lit("ﬃ"),
            member("repeat"),
            call([local(0)]),
            member("toUpperCase"),
            call([])
          )
        ),
      ]),
    ])
    expect(run(m, [10], { budget: budgetOf({ maxMemory: 1000 }) })).toBe(
      "FFI".repeat(10)
    )
    expect(
      codeOf(() => run(m, [400], { budget: budgetOf({ maxMemory: 1000 }) }))
    ).toBe("MEMORY_LIMIT")
  })

  it("handles for...of break, continue and return", () => {
    // let sum = 0
    // for (const x of xs) { if (x === 2) continue; if (x === 4) break; sum = sum + x }
    // for (const y of xs) { if (y === 3) return sum * 10 }
    const xs = arrayOf(lit(1), lit(2), lit(3), lit(4), lit(5))
    const m = mod([
      fn(0, [], 3, [
        letSlot(0, lit(0)),
        forOf(1, xs, [
          ifStmt(bin("===", local(1), lit(2)), [cont]),
          ifStmt(bin("===", local(1), lit(4)), [brk]),
          assign(0, bin("+", local(0), local(1))),
        ]),
        forOf(2, xs, [
          ifStmt(bin("===", local(2), lit(3)), [
            ret(bin("*", local(0), lit(10))),
          ]),
        ]),
        ret(lit(-1)),
      ]),
    ])
    expect(run(m)).toBe(40)
  })

  it("charges fuel per iteration even with an empty body", () => {
    const xs = arrayOf(...Array.from({ length: 50 }, () => lit(0)))
    const m = mod([fn(0, [], 1, [forOf(0, xs, [])])])
    expect(
      codeOf(() => run(m, [], { budget: budgetOf({ maxFuel: 100 }) }))
    ).toBe("FUEL_EXCEEDED")
  })

  it("keeps switch break inside switch and propagates continue/return", () => {
    // let out = ""
    // for (const x of ["a","b","c","d","e"]) {
    //   switch (x) {
    //     case "a": out = out + "A"            // falls through
    //     case "b": out = out + "B"; break
    //     case "c": continue
    //     case "e": return out + "!"
    //     default: out = out + "?"
    //   }
    //   out = out + ","
    // }
    const sw: BoundStmt = {
      kind: "switch",
      disc: local(1),
      cases: [
        {
          test: lit("a"),
          body: [assign(0, bin("+", local(0), lit("A")))],
          offset: 0,
        },
        {
          test: lit("b"),
          body: [assign(0, bin("+", local(0), lit("B"))), brk],
          offset: 0,
        },
        { test: lit("c"), body: [cont], offset: 0 },
        {
          test: lit("e"),
          body: [ret(bin("+", local(0), lit("!")))],
          offset: 0,
        },
        {
          test: null,
          body: [assign(0, bin("+", local(0), lit("?")))],
          offset: 0,
        },
      ],
      offset: 0,
    }
    const m = mod([
      fn(0, [], 2, [
        letSlot(0, lit("")),
        forOf(1, arrayOf(lit("a"), lit("b"), lit("c"), lit("d"), lit("e")), [
          sw,
          assign(0, bin("+", local(0), lit(","))),
        ]),
        ret(lit("unreachable")),
      ]),
    ])
    expect(run(m)).toBe("AB,B,?,!")
  })

  it("rejects for...of over values other than arrays and strings", () => {
    const m = mod([fn(0, [], 1, [forOf(0, lit(42), [])])])
    expect(codeOf(() => run(m))).toBe("TYPE_ERROR")
  })

  it("short-circuits optional method calls without evaluating args", () => {
    // (a) => a.m?.(host(1))
    const { host, calls } = countingHost()
    const m = mod([
      fn(0, [idParam(0)], 1, [
        ret(chain(local(0), member("m"), call([callImport(0, lit(1))], true))),
      ]),
    ])
    const b = budgetOf()
    expect(run(m, [makeRecord([["x", 1]], b)], { host })).toBeUndefined()
    expect(run(m, [makeRecord([["m", null]], b)], { host })).toBeUndefined()
    expect(run(m, ["str"], { host })).toBeUndefined()
    expect(calls()).toBe(0)
    expect(codeOf(() => run(m, [null], { host }))).toBe("TYPE_ERROR")
    expect(codeOf(() => run(m, [makeRecord([["m", 5]], b)], { host }))).toBe(
      "TYPE_ERROR"
    )

    // (a) => a?.m(host(1))
    const opt = mod([
      fn(0, [idParam(0)], 1, [
        ret(chain(local(0), member("m", true), call([callImport(0, lit(1))]))),
      ]),
    ])
    expect(run(opt, [null], { host })).toBeUndefined()
    expect(calls()).toBe(0)
    expect(codeOf(() => run(opt, [makeRecord([], b)], { host }))).toBe(
      "DISALLOWED_METHOD"
    )
  })

  it("calls closures stored in records, arrays and via captures", () => {
    // const k = 100; const obj = { fn: (x) => x + k }; return [obj.fn(1), [obj.fn][0](2), obj["fn"]?.(3)]
    const addK = fn(
      1,
      [idParam(0)],
      1,
      [ret(bin("+", local(0), capture(0)))],
      [{ from: "local", slot: 0 }]
    )
    const m = mod([
      fn(0, [], 2, [
        letSlot(0, lit(100)),
        letSlot(1, objectOf({ fn: closure(1) })),
        ret(
          arrayOf(
            chain(local(1), member("fn"), call([lit(1)])),
            chain(
              arrayOf(chain(local(1), member("fn"))),
              index(lit(0)),
              call([lit(2)])
            ),
            chain(local(1), index(lit("fn")), call([lit(3)], true))
          )
        ),
      ]),
      addK,
    ])
    expect(toJS(run(m))).toEqual([101, 102, 103])
  })

  it("runs array callbacks through the VM", () => {
    // [1, 2, 3].map((x) => x * 2).filter((x) => x > 2).join("-")
    const dbl = fn(1, [idParam(0)], 1, [ret(bin("*", local(0), lit(2)))])
    const gt2 = fn(2, [idParam(0)], 1, [ret(bin(">", local(0), lit(2)))])
    const m = mod([
      fn(0, [], 0, [
        ret(
          chain(
            arrayOf(lit(1), lit(2), lit(3)),
            member("map"),
            call([closure(1)]),
            member("filter"),
            call([closure(2)]),
            member("join"),
            call([lit("-")])
          )
        ),
      ]),
      dbl,
      gt2,
    ])
    expect(run(m)).toBe("4-6")
  })

  it("forbids reading methods as values and unknown methods", () => {
    const read = mod([fn(0, [], 0, [ret(chain(lit("abc"), member("trim")))])])
    expect(codeOf(() => run(read))).toBe("DISALLOWED_METHOD")
    const unknown = mod([
      fn(0, [], 0, [ret(chain(lit("abc"), member("match"), call([])))]),
    ])
    expect(codeOf(() => run(unknown))).toBe("DISALLOWED_METHOD")
    const unknownBuiltin = mod([
      fn(0, [], 0, [ret({ kind: "builtin", name: "eval", offset: 0 })]),
    ])
    expect(codeOf(() => run(unknownBuiltin))).toBe("DISALLOWED_CALL")

    // First-class allowlisted builtins work as callable values and callbacks
    const firstClass = mod([
      fn(0, [], 0, [
        ret(
          arrayOf(
            chain(
              { kind: "builtin", name: "Math.max", offset: 0 },
              call([lit(3), lit(9), lit(4)])
            ),
            chain(
              arrayOf(lit(1.4), lit(2.6)),
              member("map"),
              call([{ kind: "builtin", name: "Math.round", offset: 0 }])
            ),
            bin(
              "===",
              { kind: "builtin", name: "Number", offset: 0 },
              { kind: "builtin", name: "Number", offset: 0 }
            ),
            bin(
              "===",
              { kind: "builtin", name: "Number", offset: 0 },
              { kind: "builtin", name: "String", offset: 0 }
            )
          )
        ),
      ]),
    ])
    expect(toJS(run(firstClass))).toEqual([9, [1, 3], true, false])
  })

  it("reads live values for captured outer let slots and allocates fresh cells in for...of", () => {
    // let x = 1; const read = () => x; x = 2; return read()
    const readX = fn(1, [], 0, [ret(capture(0))], [{ from: "local", slot: 0 }])
    const live = mod([
      fn(0, [], 2, [
        letSlot(0, lit(1)),
        letSlot(1, closure(1)),
        assign(0, lit(2)),
        ret(chain(local(1), call([]))),
      ]),
      readX,
    ])
    expect(run(live)).toBe(2)

    // for (const x of [10, 20]) { ... () => x } -> captures each iteration cell
    const captureLoop = fn(
      1,
      [],
      0,
      [ret(capture(0))],
      [{ from: "local", slot: 0 }]
    )
    const loopMod = mod([
      fn(0, [], 2, [
        letSlot(1, arrayOf()),
        forOf(0, arrayOf(lit(10), lit(20)), [
          assign(
            1,
            arrayOf(
              {
                kind: "array",
                elems: [{ kind: "spread", arg: local(1), offset: 0 }],
                offset: 0,
              },
              closure(1)
            )
          ),
        ]),
        ret(
          arrayOf(
            chain(local(1), index(lit(0)), index(lit(1)), call([])),
            chain(local(1), index(lit(1)), call([]))
          )
        ),
      ]),
      captureLoop,
    ])
    expect(toJS(run(loopMod))).toEqual([10, 20])
  })

  it("supports computed destructuring rest { [id]: _, ...rest }", () => {
    // (rec, id) => { const { [id]: _, ...rest } = rec; return rest }
    const pattern: BoundParam = {
      kind: "obj",
      props: [{ key: local(1), computed: true, param: idParam(2), offset: 0 }],
      restSlot: 3,
      offset: 0,
    }
    const m = mod([
      fn(0, [idParam(0), idParam(1)], 4, [
        { kind: "bindParam", param: pattern, init: local(0), offset: 0 },
        ret(arrayOf(local(2), local(3))),
      ]),
    ])
    const b = budgetOf()
    const rec = makeRecord(
      [
        ["a", 1],
        ["b", 2],
        ["c", 3],
      ],
      b
    )
    expect(toJS(run(m, [rec, "b"]))).toEqual([2, { a: 1, c: 3 }])
  })

  it("binds array patterns with defaults and rest", () => {
    // ([a = 7, , ...rest]) => [a, rest]
    const pattern: BoundParam = {
      kind: "arr",
      elems: [{ kind: "id", slot: 0, default: lit(7), offset: 0 }, null],
      restSlot: 1,
      offset: 0,
    }
    const m = mod([fn(0, [pattern], 2, [ret(arrayOf(local(0), local(1)))])])
    const b = budgetOf()
    expect(toJS(run(m, [makeArray([undefined, 2, 3, 4], b)]))).toEqual([
      7,
      [3, 4],
    ])
    expect(codeOf(() => run(m, [makeRecord([], b)]))).toBe("TYPE_ERROR")
  })

  it("spreads records, arrays and strings into objects like JS", () => {
    const spread = (arg: BoundExpr): BoundExpr => ({
      kind: "object",
      props: [{ kind: "spread", arg, offset: 0 }],
      offset: 0,
    })
    const m = mod([
      fn(0, [], 0, [
        ret(
          arrayOf(
            spread(lit("abc")),
            spread(arrayOf(lit("x"))),
            spread(lit(null)),
            spread(objectOf({ z: lit(1), "1": lit(2) }))
          )
        ),
      ]),
    ])
    expect(toJS(run(m))).toEqual([
      { ...Array.from("abc") },
      { ...["x"] },
      {},
      { "1": 2, z: 1 },
    ])
    const proto = mod([
      fn(0, [], 0, [ret(objectOf({ ["__proto__"]: lit(1) }))]),
    ])
    expect(codeOf(() => run(proto))).toBe("RESERVED_KEY")
  })

  it("meters string concatenation and templates", () => {
    // (s) => s + s
    const concat = mod([
      fn(0, [idParam(0)], 1, [ret(bin("+", local(0), local(0)))]),
    ])
    expect(
      codeOf(() =>
        run(concat, ["x".repeat(600)], {
          budget: budgetOf({ maxMemory: 1000 }),
        })
      )
    ).toBe("MEMORY_LIMIT")
    const tpl = mod([
      fn(0, [idParam(0)], 1, [
        ret({
          kind: "template",
          quasis: ["<", ">"],
          exprs: [local(0)],
          offset: 0,
        }),
      ]),
    ])
    const b = budgetOf()
    expect(run(tpl, ["ab"])).toBe("<ab>")
    expect(
      codeOf(() =>
        run(tpl, ["x".repeat(600)], { budget: budgetOf({ maxMemory: 500 }) })
      )
    ).toBe("MEMORY_LIMIT")
    expect(codeOf(() => run(tpl, [makeArray([1, 2], b)]))).toBe("TYPE_ERROR")
    expect(codeOf(() => run(tpl, [makeRecord([], b)]))).toBe("TYPE_ERROR")
  })

  it("reports STACK_OVERFLOW on runaway recursion and restores the stack", () => {
    // function f(n) { return f(n + 1) }
    const m = mod([
      fn(0, [idParam(0)], 1, [
        ret({
          kind: "callFn",
          fnId: 0,
          args: [bin("+", local(0), lit(1))],
          offset: 0,
        }),
      ]),
    ])
    const budget = budgetOf()
    expect(codeOf(() => run(m, [0], { budget }))).toBe("STACK_OVERFLOW")
    expect(budget.stackLeft).toBe(256)
  })

  it("evaluates module constants and refuses calls inside them", () => {
    const m = mod([fn(0, [], 0, [ret(bin("+", constRef(0), constRef(1)))])], {
      constSlotCount: 2,
      consts: [
        { param: idParam(0), init: lit(40), offset: 0 },
        { param: idParam(1), init: bin("+", constRef(0), lit(2)), offset: 0 },
      ],
    })
    const budget = budgetOf()
    const consts = evalModuleConsts("", m, budget)
    expect(consts).toEqual([40, 42])
    expect(run(m, [], { consts, budget })).toBe(82)

    const bad = mod([fn(0, [], 0, [ret(lit(1))])], {
      constSlotCount: 1,
      consts: [{ param: idParam(0), init: callImport(0), offset: 0 }],
    })
    expect(codeOf(() => evalModuleConsts("", bad, budgetOf()))).toBe(
      "DISALLOWED_CALL"
    )
    const badFn = mod([fn(0, [], 0, [ret(lit(1))])], {
      constSlotCount: 1,
      consts: [
        {
          param: idParam(0),
          init: { kind: "callFn", fnId: 0, args: [], offset: 0 },
          offset: 0,
        },
      ],
    })
    expect(codeOf(() => evalModuleConsts("", badFn, budgetOf()))).toBe(
      "DISALLOWED_CALL"
    )
  })

  it("attaches source spans to runtime errors", () => {
    const source = "line one\nnull.x"
    const m = mod([
      fn(0, [], 0, [
        ret({
          kind: "chain",
          base: lit(null),
          links: [{ kind: "member", prop: "x", optional: false, offset: 13 }],
          offset: 9,
        }),
      ]),
    ])
    try {
      runBoundFn(source, m, [], 0, [], noHost, budgetOf())
      expect.unreachable()
    } catch (e) {
      expect(e).toBeInstanceOf(Ts0Error)
      expect((e as Ts0Error).code).toBe("TYPE_ERROR")
      expect((e as Ts0Error).span).toEqual({ line: 2, column: 5 })
    }
  })

  it("keeps records immutable from the guest's perspective", () => {
    const b = budgetOf()
    const rec = makeRecord([["a", 1]], b) as VMRecord & { a?: number }
    expect(() => {
      ;(rec as { a?: number }).a = 2
    }).toThrow(TypeError)
    expect(rec.get("a")).toBe(1)
  })

  it("concatenates large arrays iteratively without native argument spread overflow", () => {
    const m = mod([
      fn(0, [idParam(0)], 1, [
        ret(
          chain(arrayOf(), member("concat"), call([local(0)]), member("length"))
        ),
      ]),
    ])
    const maxBudget = budgetOf({ maxMemory: 524_288, maxFuel: 1_000_000 })
    const big = makeArray(new Array<number>(130_000).fill(7), maxBudget)
    expect(run(m, [big], { budget: maxBudget })).toBe(130_000)

    const tight = budgetOf({ maxMemory: 200_000, maxFuel: 1_000_000 })
    const big2 = makeArray(new Array<number>(130_000).fill(7), tight)
    expect(codeOf(() => run(m, [big2], { budget: tight }))).toBe("MEMORY_LIMIT")
  })
})
