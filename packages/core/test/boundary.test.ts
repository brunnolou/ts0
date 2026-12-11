import { describe, expect, it } from "vitest"
import { snapshotImports } from "../src/boundary.js"
import { errorCategory } from "../src/errors.js"
import {
  compile,
  currentCallSpan,
  Ts0Error,
  type Arg,
  type CompileOptions,
  type Data,
  type Ts0ErrorCode,
} from "../src/index.js"

function expectTs0Error(fn: () => unknown, code: Ts0ErrorCode): Ts0Error {
  try {
    fn()
  } catch (err) {
    expect(err).toBeInstanceOf(Ts0Error)
    const ts0Err = err as Ts0Error
    expect(ts0Err.code).toBe(code)
    return ts0Err
  }
  throw new Error(`Expected Ts0Error(${code}) but function succeeded`)
}

describe("implicit imports", () => {
  it("rejects malformed or ungranted implicit imports without reading accessors", () => {
    let read = false
    const accessor = () => {
      read = true
      return "Text"
    }
    const hiddenModule = Object.defineProperty({}, "ui", { value: ["Text"] })
    const moduleGetter = Object.defineProperty({}, "ui", {
      enumerable: true,
      get: accessor,
    })
    const entryGetter = Object.defineProperty(["Text"], 0, { get: accessor })
    const imports = {
      ui: { Text: () => "ui", notCallable: 1 },
      other: { Text: () => "other" },
      "": { Text: () => "empty" },
      "\0": { Text: () => "nul" },
    } as unknown as CompileOptions["imports"]

    for (const implicitImports of [
      null,
      [],
      new Date(),
      hiddenModule,
      moduleGetter,
      { [Symbol("ui")]: ["Text"] },
      { unknown: ["Text"] },
      { "": ["Text"] },
      { "\0": ["Text"] },
      { ui: "Text" },
      { ui: Array(1) },
      { ui: entryGetter },
      { ui: Object.assign(["Text"], { extra: true }) },
      { ui: [""] },
      { ui: [0] },
      { ui: ["Missing"] },
      { ui: ["notCallable"] },
      { ui: ["Text"], other: ["Text"] },
    ]) {
      expectTs0Error(
        () =>
          compile("export const run = () => true", {
            imports,
            implicitImports:
              implicitImports as CompileOptions["implicitImports"],
          }),
        "INVALID_INPUT"
      )
    }
    expect(read).toBe(false)
  })

  it("grants only declared implicit names as direct calls", () => {
    const names = ["Text"]
    const options = {
      imports: { ui: { Text: () => "text", Unlisted: () => "unlisted" } },
      implicitImports: { ui: names },
    }
    const program = compile("export const run = () => Text()", options)
    names[0] = "Unlisted"
    expect(program.call("run")).toBe("text")
    expect(program.imports).toEqual([{ module: "ui", name: "Text" }])

    const original = { ...options, implicitImports: { ui: ["Text"] } }
    for (const code of [
      "export const run = () => Text",
      "export const run = () => Text.value",
    ]) {
      expectTs0Error(() => compile(code, original), "IMPORT_NOT_VALUE")
    }
    expectTs0Error(
      () => compile("export const run = () => Unlisted()", original),
      "UNKNOWN_IDENTIFIER"
    )
  })
})

describe("call metrics and host spans", () => {
  it("charges for each batch in the argument vector, including unused scalars", () => {
    const program = compile("export const read = () => 1")
    const baseline = program.callWithMetrics("read").metrics.fuelUsed
    for (const [length, cost] of [
      [0, 0],
      [1, 1],
      [16, 1],
      [17, 2],
    ] as const) {
      const args = Array.from({ length }, () => 1)
      expect(program.callWithMetrics("read", args).metrics.fuelUsed).toBe(
        baseline + cost
      )
    }
  })

  it("charges fuel for each batch of fresh array entries, including nested arrays", () => {
    const program = compile("export const read = (value) => value.length")
    const metrics = (input: Data) =>
      program.callWithMetrics("read", [input]).metrics.fuelUsed
    const baseline = metrics([])
    const items = Array.from({ length: 17 }, () => 1)

    expect(metrics(items.slice(0, 1))).toBe(baseline + 1)
    expect(metrics(items.slice(0, 16))).toBe(baseline + 1)
    expect(metrics(items)).toBe(baseline + 2)
    expect(metrics([items, [0]])).toBe(baseline + 4)

    const echo = compile("export const echo = (input) => input")
    const cached = echo.call("echo", [items])!
    expect(Object.isFrozen(cached)).toBe(true)
    expect(metrics(cached)).toBe(baseline)
  })

  it("charges fuel for skipped own keys without admitting their values", () => {
    const source = "export const read = (input) => Object.keys(input)"
    const program = compile(source)
    const baseline = program.callWithMetrics("read", [{}])
    const input = Object.defineProperties(
      {},
      {
        unset: { value: undefined, enumerable: true },
        hidden: { value: 1 },
      }
    )

    expect(program.callWithMetrics("read", [input])).toMatchObject({
      value: [],
      metrics: { fuelUsed: baseline.metrics.fuelUsed + 1 },
    })
    const tight = compile(source, {
      limits: { maxFuel: baseline.metrics.fuelUsed },
    })
    expectTs0Error(() => tight.call("read", [input]), "FUEL_EXCEEDED")
  })

  it("precharges fresh arrays before inspecting entries and meters host replies at the call site", () => {
    const input = compile(
      "export function read(value) { return value.length }",
      {
        limits: { maxFuel: 1 },
      }
    )
    expectTs0Error(() => input.call("read", Array(17)), "FUEL_EXCEEDED")
    expectTs0Error(() => input.call("read", [Array(17)]), "FUEL_EXCEEDED")

    const source =
      'import { read } from "host"\nexport const run = () => read()'
    const items = Array.from({ length: 17 }, () => 1)
    const cached = compile("export const echo = (input) => input").call(
      "echo",
      [items]
    )!
    let reply: Data = cached
    const imports = { host: { read: () => reply } }
    const program = compile(source, { imports })
    const baseline = program.callWithMetrics("run")
    reply = items
    expect(program.callWithMetrics("run").metrics.fuelUsed).toBe(
      baseline.metrics.fuelUsed + 2
    )
    const tight = compile(source, {
      imports,
      limits: { maxFuel: baseline.metrics.fuelUsed },
    })
    expect(
      expectTs0Error(() => tight.call("run"), "FUEL_EXCEEDED").span
    ).toEqual({ line: 2, column: 26 })
  })

  it("charges memory for a scalar String conversion", () => {
    const source = `export const format = (value) => String(value)`
    const program = compile(source)
    const result = program.callWithMetrics("format", [123456])
    expect(result.value).toBe("123456")
    expect(result.metrics.peakMemory).toBeGreaterThanOrEqual(7)
    const limited = compile(source, {
      limits: { maxMemory: result.metrics.peakMemory - 1 },
    })
    expectTs0Error(() => limited.call("format", [123456]), "MEMORY_LIMIT")
  })

  it("reports frozen per-call measurements with the ordinary result and errors", () => {
    const program = compile(
      'export const run = (text: string) => [text + "!"]',
      { limits: { maxFuel: 100, maxMemory: 1000 } }
    )
    const args = ["a short input"] as const
    const { value, metrics } = program.callWithMetrics("run", args)
    expect(value).toEqual(program.call("run", args))
    expect(metrics).toMatchObject({ maxFuel: 100, maxMemory: 1000 })
    expect(Object.isFrozen(metrics)).toBe(true)
    expect(metrics.fuelUsed).toBeGreaterThan(0)
    expect(metrics.peakMemory).toBeGreaterThan(0)
    expect(metrics.fuelUsed).toBeLessThanOrEqual(metrics.maxFuel)
    expect(metrics.peakMemory).toBeLessThanOrEqual(metrics.maxMemory)
    expect(program.callWithMetrics("run", args).metrics).toEqual(metrics)
    expectTs0Error(() => program.callWithMetrics("missing"), "MISSING_EXPORT")
  })

  it("reports the import call site and the guest result conversion phase", () => {
    let seen: ReturnType<typeof currentCallSpan>
    const failure = new Ts0Error("UNSAFE_DATA", "host rejected value")
    const program = compile(
      'import { bad } from "host"\nexport function fetch(throws) {\n  return bad(throws)\n}\nexport const output = () => ({ value: 1 / 0 })',
      {
        imports: {
          host: {
            bad: (throws) => {
              seen = currentCallSpan()
              if (throws) {
                throw failure
              }
              return new Date() as unknown as Data
            },
          },
        },
      }
    )
    expect(
      expectTs0Error(() => program.call("fetch", [false]), "UNSAFE_DATA").span
    ).toEqual({ line: 3, column: 10 })
    expect(seen).toEqual({ line: 3, column: 10 })
    expect(
      expectTs0Error(() => program.call("fetch", [true]), "UNSAFE_DATA")
    ).toBe(failure)
    expect(failure.span).toBeUndefined()
    expect(
      expectTs0Error(
        () => program.callWithMetrics("output"),
        "NON_FINITE_NUMBER"
      )
    ).toMatchObject({
      message: expect.stringContaining(
        'converting the guest result of "output"'
      ),
      phase: "guest-result",
    })
  })

  it("reports a host argument closure without a result location", () => {
    const program = compile(
      'import { read } from "host"; export const run = () => read({ inner: [() => 1] })',
      { imports: { host: { read: () => undefined } } }
    )
    const error = expectTs0Error(() => program.call("run"), "UNSAFE_DATA")
    expect(Object.getPrototypeOf(error)).toBe(Ts0Error.prototype)
    expect(error.phase).toBeUndefined()
    expect(error.message).toBe("Pass data, not a function.")
  })

  it("names only the nearest field of a returned closure and bounds the key", () => {
    const source = `export const run = () => ${"[".repeat(15)}({"key${"x".repeat(8000)}": () => 1})${"]".repeat(15)}`
    const program = compile(source)
    const error = expectTs0Error(() => program.call("run"), "UNSAFE_DATA")
    expect(error.message).toBe(
      `Pass data, not a function at field "key${"x".repeat(37)}...".`
    )
    expect(error.phase).toBe("guest-result")
    let data = compile(source.replace("() => 1}", "1}")).call("run")
    for (let depth = 0; depth < 15; depth++) {
      expect(Array.isArray(data)).toBe(true)
      data = (data as readonly Data[])[0]
    }
    expect(data).toEqual({ ["key" + "x".repeat(8000)]: 1 })
  })

  it("scans a returned record once when many scalar fields equal its props", () => {
    const input: Record<string, Data> = { props: 0, children: [] }
    for (let i = 0; i < 8000; i++) {
      input["f" + i] = 0
    }
    const program = compile(
      "export const run = (input) => ({ ...input, bad: () => 1 })",
      { limits: { maxMemory: 524288 } }
    )
    const start = performance.now()
    expect(
      expectTs0Error(() => program.call("run", [input]), "UNSAFE_DATA")
    ).toMatchObject({ message: 'Pass data, not a function at field "bad".' })
    expect(performance.now() - start).toBeLessThan(1000)
  })

  it("uses the nearest index for a closure inside a returned array", () => {
    const program = compile(
      "export const run = () => ({ values: [0, () => 1] })"
    )
    expect(
      expectTs0Error(() => program.call("run"), "UNSAFE_DATA")
    ).toMatchObject({
      message: "Pass data, not a function at index 1.",
      phase: "guest-result",
    })
  })

  it("rejects misspelled compile and limit fields with their nearest spelling", () => {
    const source = "export const f = () => 1"
    const limits = { maxFuel: 50, maxMemroy: 1024 }
    const options = { limits: { maxFuel: 50 }, implictImports: {} }
    const invalidLimit = expectTs0Error(
      () => compile(source, { limits }),
      "INVALID_LIMIT"
    )
    expect(invalidLimit.message).toMatch(/"maxMemroy".*"maxMemory"/)
    const invalidOption = expectTs0Error(
      () => compile(source, options),
      "INVALID_LIMIT"
    )
    expect(invalidOption.message).toMatch(/"implictImports".*"implicitImports"/)
  })

  it("exposes a frozen span only during a host import, including a throwing call", () => {
    const failure = new Error("Host failure")
    const seen: ReturnType<typeof currentCallSpan>[] = []
    const program = compile(
      'import { host } from "test"\nexport const run = (fail: boolean) => {\n  return host(fail)\n}',
      {
        imports: {
          test: {
            host(fail) {
              const span = currentCallSpan()
              expect(currentCallSpan()).toBe(span)
              expect(Object.isFrozen(span)).toBe(true)
              seen.push(span)
              if (fail) {
                throw failure
              }
              return true
            },
          },
        },
      }
    )
    expect(currentCallSpan()).toBeUndefined()
    expect(program.call("run", [false])).toBe(true)
    expect(currentCallSpan()).toBeUndefined()
    expect(() => program.callWithMetrics("run", [true])).toThrow(failure)
    expect(currentCallSpan()).toBeUndefined()
    expect(seen).toEqual([
      { line: 3, column: 10 },
      { line: 3, column: 10 },
    ])
  })
})

describe("boundary: undefined absence rule", () => {
  it("omits undefined object properties inbound and outbound", () => {
    const prog = compile(`
      export function inspect(obj: { a: number; opt?: number }) {
        return {
          keys: Object.keys(obj),
          hasOpt: Object.hasOwn(obj, "opt"),
          optVal: obj.opt,
          out: { keep: 1, drop: undefined },
        }
      }
    `)

    const res = prog.call("inspect", [
      { a: 10, opt: undefined } as unknown as Data,
    ]) as {
      keys: string[]
      hasOpt: boolean
      optVal?: unknown
      out: Record<string, Data>
    }

    expect(res.keys).toEqual(["a"])
    expect(res.hasOpt).toBe(false)
    expect("optVal" in res).toBe(false)
    expect("drop" in res.out).toBe(false)
    expect(Object.keys(res.out)).toEqual(["keep"])
  })

  it("rejects undefined elements and sparse holes in arrays", () => {
    const prog = compile(`
      export function id(x: unknown) {
        return x
      }
      export function badArrayReturn() {
        return [1, undefined, 3]
      }
    `)

    expectTs0Error(
      () => prog.call("id", [[1, undefined, 3] as unknown as Data]),
      "UNSAFE_DATA"
    )
    // eslint-disable-next-line no-sparse-arrays
    const sparse = [1, , 3] as unknown as Data
    expectTs0Error(() => prog.call("id", [sparse]), "UNSAFE_DATA")
    // eslint-disable-next-line no-sparse-arrays
    const sparseArgs = [, 2] as unknown as readonly Data[]
    expectTs0Error(() => prog.call("id", sparseArgs), "UNSAFE_DATA")
    expectTs0Error(() => prog.call("badArrayReturn"), "UNSAFE_DATA")
  })

  it("passes top-level undefined args to trigger defaults and returns undefined for void", () => {
    const prog = compile(`
      export function greet(name = "world", count = 2) {
        return name + ":" + String(count)
      }
      export function nothing(): void {
        const x = 1
      }
      export function explicitUndefined() {
        return undefined
      }
    `)

    expect(prog.call("greet", [undefined, 5])).toBe("world:5")
    expect(prog.call("nothing")).toBeUndefined()
    expect(prog.call("explicitUndefined")).toBeUndefined()
  })

  it("handles void host imports and top-level undefined host arguments", () => {
    const seen: unknown[] = []
    const prog = compile(
      `
      import { notify, pass } from "host"
      export function run() {
        const res = notify("ping", undefined)
        const arrCheck = pass(undefined)
        return { res, arrCheck, isUndef: res === undefined }
      }
    `,
      {
        imports: {
          host: {
            notify(msg, extra) {
              seen.push([msg, extra])
            },
            pass(v) {
              return v === undefined ? "got-undefined" : "other"
            },
          },
        },
      }
    )

    const out = prog.call("run") as Record<string, Data>
    expect(seen).toEqual([["ping", undefined]])
    expect("res" in out).toBe(false)
    expect(out).toEqual({ arrCheck: "got-undefined", isUndef: true })

    const badHostArrProg = compile(
      `
      import { take } from "host"
      export function run() {
        return take([1, undefined])
      }
    `,
      {
        imports: {
          host: {
            take(x) {
              return x
            },
          },
        },
      }
    )
    expectTs0Error(() => badHostArrProg.call("run"), "UNSAFE_DATA")
  })
})

describe("boundary: non-finite numbers and promises", () => {
  it("rejects NaN and +/-Infinity inbound, outbound, and across host calls", () => {
    const prog = compile(
      `
      import { echo } from "host"
      export function id(x: number) {
        return x
      }
      export function makeNaN() {
        return 0 / 0
      }
      export function makeInf() {
        return { v: 1 / 0 }
      }
      export function callHostNaN() {
        return echo(0 / 0)
      }
      export function callHostBadReturn() {
        return echo(1)
      }
    `,
      {
        imports: {
          host: {
            echo(v) {
              if (v === 1) {
                return Number.NEGATIVE_INFINITY
              }
              return v
            },
          },
        },
      }
    )

    expectTs0Error(() => prog.call("id", [Number.NaN]), "NON_FINITE_NUMBER")
    expectTs0Error(
      () => prog.call("id", [Number.POSITIVE_INFINITY]),
      "NON_FINITE_NUMBER"
    )
    expectTs0Error(
      () => prog.call("id", [{ nested: [Number.NEGATIVE_INFINITY] }]),
      "NON_FINITE_NUMBER"
    )
    expectTs0Error(() => prog.call("makeNaN"), "NON_FINITE_NUMBER")
    expectTs0Error(() => prog.call("makeInf"), "NON_FINITE_NUMBER")

    const hostErr = expectTs0Error(
      () => prog.call("callHostNaN"),
      "NON_FINITE_NUMBER"
    )
    expect(hostErr.span).toBeDefined()
    expectTs0Error(() => prog.call("callHostBadReturn"), "NON_FINITE_NUMBER")
  })

  it("rejects Promises and thenables inbound and from host returns", () => {
    class CustomThenable {
      then(): void {}
    }

    const prog = compile(
      `
      import { asyncHost, thenableHost } from "host"
      export function id(x: unknown) {
        return x
      }
      export function callAsync() {
        return asyncHost()
      }
      export function callThenable() {
        return thenableHost()
      }
    `,
      {
        imports: {
          host: {
            asyncHost: (() => Promise.resolve(42)) as unknown as () => Data,
            thenableHost: (() => ({
              then() {},
            })) as unknown as () => Data,
          },
        },
      }
    )

    expectTs0Error(
      () => prog.call("id", [Promise.resolve(1) as unknown as Data]),
      "PROMISE_FORBIDDEN"
    )
    expectTs0Error(
      () => prog.call("id", [{ then: () => {} } as unknown as Data]),
      "PROMISE_FORBIDDEN"
    )
    expectTs0Error(
      () => prog.call("id", [new CustomThenable() as unknown as Data]),
      "PROMISE_FORBIDDEN"
    )
    const arrThenable = [1] as unknown[] & { then?: () => void }
    arrThenable.then = () => {}
    expectTs0Error(
      () => prog.call("id", [arrThenable as unknown as Data]),
      "PROMISE_FORBIDDEN"
    )
    expectTs0Error(() => prog.call("callAsync"), "PROMISE_FORBIDDEN")
    expectTs0Error(() => prog.call("callThenable"), "PROMISE_FORBIDDEN")
  })
})

describe("boundary: frozen outputs and WeakMap structural sharing", () => {
  it("charges the whole returned tree once and retains a shared child's identity", () => {
    const source = `export const pair = () => {
      const row = [1, 2, 3, 4]
      return [row, row]
    }`
    const run = (maxMemory: number) =>
      compile(source, { limits: { maxMemory } }).callWithMetrics("pair")
    const { value, metrics } = run(64)
    const pair = value as readonly Arg[]
    expect(pair[0]).toBe(pair[1])
    expect(metrics.peakMemory).toBe(21)
    expectTs0Error(() => run(17), "MEMORY_LIMIT")
  })

  it("deep-freezes returned objects and arrays and preserves identity across step() calls", () => {
    const prog = compile(
      `
      export function step(
        state: { big: number[]; count: number; opt?: number },
        ev: { delta: number }
      ) {
        return {
          big: state.big,
          count: state.count + ev.delta,
          opt: undefined,
        }
      }
      export function pair() {
        const shared = [1, 2, 3]
        return [shared, shared]
      }
    `,
      { limits: { maxMemory: 1_500 } }
    )

    const bigInput = Array.from({ length: 400 }, (_, i) => i)
    const res1 = prog.call("step", [
      { big: bigInput, count: 0 },
      { delta: 1 },
    ]) as { big: readonly number[]; count: number }

    expect(Object.isFrozen(res1)).toBe(true)
    expect(Object.isFrozen(res1.big)).toBe(true)
    expect(() => {
      ;(res1 as { count: number }).count = 999
    }).toThrow(TypeError)

    const res2 = prog.call("step", [res1, { delta: 2 }]) as {
      big: readonly number[]
      count: number
    }
    expect(res2.count).toBe(3)
    expect(Object.is(res1.big, res2.big)).toBe(true)

    // Repeated round-trips stay O(1) for the cached big array.
    let cur: { big: readonly number[]; count: number } = res2
    for (let i = 0; i < 20; i++) {
      cur = prog.call("step", [cur, { delta: 1 }]) as {
        big: readonly number[]
        count: number
      }
      expect(Object.is(res1.big, cur.big)).toBe(true)
    }
    expect(cur.count).toBe(23)

    const pairRes = prog.call("pair") as [readonly number[], readonly number[]]
    expect(Object.is(pairRes[0], pairRes[1])).toBe(true)
  })

  it("never stale-caches host-mutable objects and enforces target program limits on cached values", () => {
    const prog = compile(`
      export function read(obj: { items: number[] }) {
        return obj.items.length
      }
      export function wrap(x: unknown) {
        return [x]
      }
      export function id(x: unknown) {
        return x
      }
    `)

    const mutable = { items: [1, 2] }
    expect(prog.call("read", [mutable])).toBe(2)
    mutable.items.push(3, 4)
    expect(prog.call("read", [mutable])).toBe(4)

    const producer = compile(`
      export function makeBig() {
        return [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
      }
      export function makeDeep() {
        let x: unknown = [1]
        for (const _ of [
          1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
          21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37,
          38, 39, 40, 41, 42, 43, 44, 45, 46, 47,
        ]) {
          x = [x]
        }
        return x
      }
    `)

    const bigFrozen = producer.call("makeBig") as Data
    const tinyLimitProg = compile(
      `export function id(x: unknown) { return x }`,
      { limits: { maxMemory: 5 } }
    )
    expectTs0Error(() => tinyLimitProg.call("id", [bigFrozen]), "MEMORY_LIMIT")

    const deep48 = producer.call("makeDeep") as Data
    expectTs0Error(() => prog.call("wrap", [deep48]), "DEPTH_LIMIT")
    expectTs0Error(() => prog.call("id", [[deep48]]), "DEPTH_LIMIT")

    // Returning the tree fits alongside a fresh 500-item array because the
    // reused input skips inbound copying.
    const o1Prog = compile(
      `
      export function init(arr: number[]) {
        return { big: arr }
      }
      export function reuse(big: number[], extra: number[]) {
        return { big, extraLen: extra.length }
      }
    `,
      { limits: { maxMemory: 1_500 } }
    )
    const big700 = Array.from({ length: 700 }, (_, i) => i)
    const initOut = o1Prog.call("init", [big700]) as {
      big: readonly number[]
    }
    const extra500 = Array.from({ length: 500 }, (_, i) => i)
    const reuseOut = o1Prog.call("reuse", [initOut.big, extra500]) as {
      big: readonly number[]
      extraLen: number
    }
    expect(reuseOut.extraLen).toBe(500)
    expect(Object.is(reuseOut.big, initOut.big)).toBe(true)
  })
})

describe("boundary: re-entry guard, host call conventions, and unsafe inputs", () => {
  it("forbids re-entry into same program, other programs, or compile(), and resets after error", () => {
    const other = compile(`export function ping() { return "pong" }`)
    let targetProg: ReturnType<typeof compile> | undefined
    let caughtSecond = false

    const prog = compile(
      `
      import { reenterSame, reenterOther, reenterCompile, reenterSwallow } from "host"
      export function go(mode: string) {
        if (mode === "same") {
          return reenterSame()
        }
        if (mode === "other") {
          return reenterOther()
        }
        if (mode === "compile") {
          return reenterCompile()
        }
        return reenterSwallow()
      }
      export function ok() {
        return 42
      }
    `,
      {
        imports: {
          host: {
            reenterSame() {
              return targetProg!.call("ok")
            },
            reenterOther() {
              return other.call("ping")
            },
            reenterCompile() {
              const p = compile(null as unknown as string)
              return p.call("f")
            },
            reenterSwallow() {
              try {
                other.call("ping")
              } catch {
                // Second re-entry must STILL fail while outer call is active.
                try {
                  other.call("ping")
                } catch (err2) {
                  caughtSecond =
                    err2 instanceof Ts0Error &&
                    err2.code === "REENTRY_FORBIDDEN"
                }
              }
              return caughtSecond
            },
          },
        },
      }
    )
    targetProg = prog

    expectTs0Error(() => prog.call("go", ["same"]), "REENTRY_FORBIDDEN")
    expectTs0Error(() => prog.call("go", ["other"]), "REENTRY_FORBIDDEN")
    expectTs0Error(() => prog.call("go", ["compile"]), "REENTRY_FORBIDDEN")
    expect(prog.call("go", ["swallow"])).toBe(true)
    expect(prog.call("ok")).toBe(42)
  })

  it("invokes host functions with this === undefined and propagates host errors unwrapped", () => {
    class CustomHostError extends Error {}
    let observedThis: unknown = "sentinel"

    const prog = compile(
      `
      import { checkThis, failMsg, failRange, failCustom } from "host"
      export function testThis() {
        return checkThis()
      }
      export function throwMsg() {
        return failMsg()
      }
      export function throwRange() {
        return failRange()
      }
      export function throwCustom() {
        return failCustom()
      }
    `,
      {
        imports: {
          host: {
            checkThis(this: unknown) {
              observedThis = this
              return this === undefined
            },
            failMsg() {
              throw new Error("db down")
            },
            failRange() {
              throw new RangeError("host range failure")
            },
            failCustom() {
              throw new CustomHostError("custom failure")
            },
          },
        },
      }
    )

    expect(prog.call("testThis")).toBe(true)
    expect(observedThis).toBeUndefined()
    expect(() => prog.call("throwMsg")).toThrowError("db down")
    expect(() => prog.call("throwRange")).toThrow(RangeError)
    expect(() => prog.call("throwCustom")).toThrow(CustomHostError)
  })

  it("rejects non-JSON inputs, getters, symbol keys, cycles, deep nesting, and __proto__", () => {
    const prog = compile(`
      export function id(x: unknown) {
        return x
      }
    `)

    expectTs0Error(
      () => prog.call("id", [new Date() as unknown as Data]),
      "UNSAFE_DATA"
    )
    expectTs0Error(
      () => prog.call("id", [new Map() as unknown as Data]),
      "UNSAFE_DATA"
    )
    expectTs0Error(
      () => prog.call("id", [new Set() as unknown as Data]),
      "UNSAFE_DATA"
    )
    expectTs0Error(
      () => prog.call("id", [/abc/ as unknown as Data]),
      "UNSAFE_DATA"
    )
    expectTs0Error(
      () => prog.call("id", [Symbol("s") as unknown as Data]),
      "UNSAFE_DATA"
    )
    expectTs0Error(
      () => prog.call("id", [10n as unknown as Data]),
      "UNSAFE_DATA"
    )
    expectTs0Error(
      () => prog.call("id", [(() => 1) as unknown as Data]),
      "UNSAFE_DATA"
    )

    let getterInvoked = false
    const withGetter = {
      get secret() {
        getterInvoked = true
        return 1
      },
    }
    expectTs0Error(
      () => prog.call("id", [withGetter as unknown as Data]),
      "UNSAFE_DATA"
    )
    expect(getterInvoked).toBe(false)

    const arrWithGetter = [1]
    Object.defineProperty(arrWithGetter, 0, {
      enumerable: true,
      get() {
        getterInvoked = true
        return 1
      },
    })
    expectTs0Error(
      () => prog.call("id", [arrWithGetter as unknown as Data]),
      "UNSAFE_DATA"
    )
    expect(getterInvoked).toBe(false)

    const withSym = { [Symbol("k")]: 1 }
    expectTs0Error(
      () => prog.call("id", [withSym as unknown as Data]),
      "UNSAFE_DATA"
    )

    const cycleObj: Record<string, unknown> = {}
    cycleObj.self = cycleObj
    expectTs0Error(
      () => prog.call("id", [cycleObj as unknown as Data]),
      "CYCLE_DETECTED"
    )

    const cycleArr: unknown[] = []
    cycleArr.push(cycleArr)
    expectTs0Error(
      () => prog.call("id", [cycleArr as unknown as Data]),
      "CYCLE_DETECTED"
    )

    // Acyclic shared DAG on host side is valid (not a cycle).
    const shared = { ok: true }
    expect(prog.call("id", [[shared, shared]])).toEqual([
      { ok: true },
      { ok: true },
    ])

    // Depth 48 succeeds; depth 49 fails.
    let ok48: Data = 1
    for (let i = 0; i < 48; i++) {
      ok48 = [ok48]
    }
    expect(prog.call("id", [ok48])).toEqual(ok48)
    const bad49: Data = [ok48]
    expectTs0Error(() => prog.call("id", [bad49]), "DEPTH_LIMIT")

    const withProto = JSON.parse('{"__proto__": {"admin": true}}') as Data
    expectTs0Error(() => prog.call("id", [withProto]), "RESERVED_KEY")

    // Ordinary constructor/toString/hasOwnProperty data keys work normally.
    const safeKeysObj = {
      constructor: "c",
      toString: "t",
      hasOwnProperty: true,
    }
    expect(prog.call("id", [safeKeysObj])).toEqual(safeKeysObj)
  })

  it("exposes frozen Program.exports / Program.imports metadata and validates entry inputs", () => {
    const prog = compile(
      `
      import { log } from "env"
      import { add as plus } from "math"
      function internal() {
        log("hi")
        return plus(1, 2)
      }
      export function main() {
        return internal()
      }
      export { internal as runInternal }
    `,
      {
        imports: {
          env: { log() {} },
          math: { add: (a, b) => Number(a) + Number(b) },
        },
      }
    )

    expect(Object.isFrozen(prog)).toBe(true)
    expect(Object.isFrozen(prog.exports)).toBe(true)
    expect(Object.isFrozen(prog.imports)).toBe(true)
    expect(prog.exports).toEqual(["main", "runInternal"])
    expect(prog.imports).toEqual([
      { module: "env", name: "log" },
      { module: "math", name: "add" },
    ])
    expect(Object.isFrozen(prog.imports[0])).toBe(true)

    expectTs0Error(() => prog.call("doesNotExist"), "MISSING_EXPORT")
    expectTs0Error(() => prog.call(123 as unknown as string), "INVALID_INPUT")
    expectTs0Error(
      () => prog.call("main", "not-array" as unknown as readonly Data[]),
      "INVALID_INPUT"
    )
    expectTs0Error(() => compile(123 as unknown as string), "INVALID_INPUT")
    expectTs0Error(
      () => compile("export function f() { return 1 }", null as never),
      "INVALID_INPUT"
    )

    // snapshotImports rejects invalid shapes and non-function data ignores safely.
    expectTs0Error(() => snapshotImports(null as never), "INVALID_INPUT")
    expectTs0Error(() => snapshotImports([] as never), "INVALID_INPUT")
    expectTs0Error(
      () => snapshotImports({ env: null } as never),
      "INVALID_INPUT"
    )
    const snap = snapshotImports({
      env: {
        ok: () => 1,
        ignoredVal: 42,
      } as unknown as Record<string, () => Data>,
    })
    expect(snap.allowed.get("env")?.has("ok")).toBe(true)
    expect(snap.allowed.get("env")?.has("ignoredVal")).toBe(false)
    expect(
      snap.resolve([
        { module: "env", name: "ok" },
        { module: "env", name: "ignoredVal" },
      ])[1]
    ).toBeUndefined()
  })

  it("inspects options and limits safely in boundary without invoking getters", () => {
    let getterCalled = 0
    const evilOptions = {}
    Object.defineProperty(evilOptions, "limits", {
      enumerable: true,
      get() {
        getterCalled += 1
        return { maxFuel: 100 }
      },
    })
    expectTs0Error(
      () => compile("export function f() { return 1 }", evilOptions as never),
      "INVALID_INPUT"
    )
    expect(getterCalled).toBe(0)

    const evilLimits = {}
    Object.defineProperty(evilLimits, "maxFuel", {
      enumerable: true,
      get() {
        getterCalled += 1
        return 100
      },
    })
    expectTs0Error(
      () =>
        compile("export function f() { return 1 }", {
          limits: evilLimits as never,
        }),
      "INVALID_LIMIT"
    )
    expect(getterCalled).toBe(0)

    const symKey = Symbol("x")
    expectTs0Error(
      () =>
        compile("export function f() { return 1 }", {
          [symKey]: 1,
        } as never),
      "INVALID_INPUT"
    )
    expectTs0Error(
      () =>
        compile("export function f() { return 1 }", {
          limits: { [symKey]: 1 } as never,
        }),
      "INVALID_LIMIT"
    )
  })

  it("rejects first-class builtins crossing the boundary as UNSAFE_DATA", () => {
    const prog = compile(
      `
      import { sink } from "host"
      export function retNum() {
        return Number
      }
      export function retRound() {
        return { fn: Math.round }
      }
      export function passToHost() {
        return sink(Boolean)
      }
    `,
      { imports: { host: { sink: (v) => v } } }
    )

    expectTs0Error(() => prog.call("retNum"), "UNSAFE_DATA")
    expectTs0Error(() => prog.call("retRound"), "UNSAFE_DATA")
    expectTs0Error(() => prog.call("passToHost"), "UNSAFE_DATA")
  })

  it("keeps imports distinct when module/name strings contain null bytes", () => {
    const prog = compile(
      `
      import { c as first } from "a\\0b"
      import { "b\\0c" as second } from "a"
      export function main() {
        return [first(), second()]
      }
    `,
      {
        imports: {
          "a\0b": { c: () => "mod-with-nul" },
          a: { "b\0c": () => "name-with-nul" },
        },
      }
    )

    expect(prog.imports).toEqual([
      { module: "a", name: "b\0c" },
      { module: "a\0b", name: "c" },
    ])
    expect(prog.call("main")).toEqual(["mod-with-nul", "name-with-nul"])
  })

  it("invokes host functions via Reflect.apply even with overridden apply or null prototype", () => {
    let sawApplyOverrideThis: unknown = "unset"
    const withOwnApply = Object.assign(
      function addOne(this: unknown, x: Arg) {
        sawApplyOverrideThis = this
        return Number(x) + 1
      },
      {
        apply() {
          return 99
        },
      }
    )

    let sawNullProtoThis: unknown = "unset"
    const nullProtoFn = Object.setPrototypeOf(function addOne(
      this: unknown,
      x: Arg
    ) {
      sawNullProtoThis = this
      return Number(x) + 1
    }, null)

    const prog = compile(
      `
      import { ownApply, nullProto } from "host"
      export function main() {
        return [ownApply(1), nullProto(1)]
      }
    `,
      {
        imports: {
          host: {
            ownApply: withOwnApply as unknown as (x: Arg) => Data,
            nullProto: nullProtoFn as (x: Arg) => Data,
          },
        },
      }
    )

    expect(prog.call("main")).toEqual([2, 2])
    expect(sawApplyOverrideThis).toBeUndefined()
    expect(sawNullProtoThis).toBeUndefined()
  })

  it("preserves exact identity for host exceptions including primitives, errors, and promises", () => {
    const sentinelRange = new RangeError("host-range-identity")
    const sentinelPromise = Promise.resolve()
    const prog = compile(
      `
      import { throwVal } from "host"
      export function run(kind: string) {
        return throwVal(kind)
      }
    `,
      {
        imports: {
          host: {
            throwVal(kind) {
              if (kind === "range") {
                throw sentinelRange
              }
              if (kind === "promise") {
                throw sentinelPromise
              }
              if (kind === "str") {
                throw "host-string-err"
              }
              if (kind === "zero") {
                throw 0
              }
              throw null
            },
          },
        },
      }
    )

    let caughtRange: unknown
    try {
      prog.call("run", ["range"])
    } catch (e) {
      caughtRange = e
    }
    expect(Object.is(caughtRange, sentinelRange)).toBe(true)

    for (const [kind, expected] of [
      ["str", "host-string-err"],
      ["zero", 0],
      ["null", null],
      ["promise", sentinelPromise],
    ] as const) {
      let caught: unknown = "SENTINEL"
      try {
        prog.call("run", [kind])
      } catch (e) {
        caught = e
      }
      expect(Object.is(caught, expected)).toBe(true)
    }
  })

  it("exposes Ts0Error.category and supports direct export const arrow functions", () => {
    expect(errorCategory("INVALID_INPUT")).toBe("input")
    expect(errorCategory("FUEL_EXCEEDED")).toBe("limit")
    expect(errorCategory("SYNTAX_ERROR")).toBe("syntax")
    expect(errorCategory("UNSUPPORTED_TYPE")).toBe("type")
    expect(errorCategory("MISSING_EXPORT")).toBe("binding")
    expect(errorCategory("UNKNOWN_IMPORT")).toBe("capability")
    expect(errorCategory("DISALLOWED_METHOD")).toBe("runtime")
    expect(errorCategory("PROMISE_FORBIDDEN")).toBe("unsafe-data")
    expect(errorCategory("INTERNAL_ERROR")).toBe("internal")

    const err = new Ts0Error("MEMORY_LIMIT", "oom")
    expect(err.name).toBe("Ts0Error")
    expect(err.category).toBe("limit")

    const prog = compile(`
      export const add = (a: number, b: number) => a + b
      export const a = (x: number) => x + 1, b = (x: number) => x * 2
    `)
    expect(prog.exports).toEqual(["a", "add", "b"])
    expect(prog.call("add", [2, 3])).toBe(5)
    expect(prog.call("a", [10])).toBe(11)
    expect(prog.call("b", [10])).toBe(20)

    expectTs0Error(() => compile(`export const x = 42`), "MISSING_EXPORT")
  })
})

it.each([
  [43_000, 10_800, undefined],
  [348_000, 87_000, { maxFuel: 1_000_000, maxMemory: 524_288 }],
] as const)(
  "precharges hostile native string searches (%i/%i)",
  (hay, needle, limits) => {
    const program = compile(
      `export function main() {
    const a = "a".repeat(${hay})
    const n = a.slice(0, ${needle - 1}) + "b"
    let hits = 0
    for (const i of [${Array(40).fill(0).join(",")}]) {
      if (a.lastIndexOf(n) >= 0) { hits = hits + 1 }
    }
    return hits
  }`,
      { limits }
    )
    expect(() => program.call("main")).toThrow(
      expect.objectContaining({ code: "FUEL_EXCEEDED" })
    )
  }
)
