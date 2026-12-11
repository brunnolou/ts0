import { describe, expect, it } from "vitest"
import { compile, type Arg, type CompileOptions } from "../src/index.js"

const indexes = (length: number) => Array.from({ length }, (_, i) => i)

const bigArray = indexes(32)
const arraySource = `
  const BIG = [${bigArray.join(", ")}]
  export function big() { return BIG }
  export function both(xs: number[]) { return BIG }
`

const nestedSource = `
  import { reply } from "host"
  const RECORD = { nested: { items: [1, 2, 3], label: "content" } }
  export function record(input: unknown) { return RECORD }
  export function nested(input: unknown) { return RECORD.nested }
  export function items(input: unknown) { return RECORD.nested.items }
  export function throughReply(input: unknown) { return reply(RECORD.nested) }
`

const imports: CompileOptions["imports"] = {
  host: {
    reply: (value) => (value === undefined ? undefined : { value }),
  },
}

function permutations<T>(values: readonly T[]): T[][] {
  if (values.length === 0) {
    return [[]]
  }
  return values.flatMap((value, i) =>
    permutations([...values.slice(0, i), ...values.slice(i + 1)]).map(
      (rest) => [value, ...rest]
    )
  )
}

describe("call limit determinism", () => {
  it("returns the same large constant on fresh and warm programs", () => {
    // 64 units admits the 32-element constant plus the result tree charge.
    const options = { limits: { maxMemory: 64 } }
    const fresh = compile(arraySource, options)
    const warm = compile(arraySource, options)
    const earlier = warm.call("big")

    const coldResult = fresh.callWithMetrics("both", [indexes(20)])
    const warmResult = warm.callWithMetrics("both", [indexes(20)])
    expect(coldResult.value).toEqual(bigArray)
    expect(coldResult).toEqual(warmResult)
    expect(warmResult.value).toBe(earlier)
  })

  it("keeps metrics stable for every order and repetition, including nested host replies", () => {
    const calls: [string, () => Arg[]][] = [
      ["record", () => [{ input: [1] }]],
      ["nested", () => [[1, 2, 3]]],
      ["items", () => [{ input: "items" }]],
      ["throughReply", () => [{ more: [1, 2] }]],
    ]
    const program = compile(nestedSource, { imports })
    const expected = new Map(
      calls.map(([name, args]) => [name, program.callWithMetrics(name, args())])
    )
    for (const order of permutations(calls)) {
      const independent = compile(nestedSource, { imports })
      for (const [name, args] of [...order, ...order]) {
        expect(program.callWithMetrics(name, args())).toEqual(
          expected.get(name)
        )
        expect(independent.callWithMetrics(name, args())).toEqual(
          expected.get(name)
        )
      }
    }

    const nested = program.call("nested")
    expect((program.call("record") as { nested: Arg }).nested).toBe(nested)
    expect((program.call("throughReply") as { value: Arg }).value).toBe(nested)
  })

  const nearLimitExports = ["record", "items", "throughReply"]
  it.each(nearLimitExports)(
    "%s passes at the memory limit and fails one unit below in every order",
    (target) => {
      const run = (maxMemory: number) =>
        compile(nestedSource, { imports, limits: { maxMemory } })
      const args = (name: string) =>
        name === target ? [indexes(100)] : [{ flag: true }]
      const { metrics } = run(1_000).callWithMetrics(target, args(target))
      for (const order of permutations(nearLimitExports)) {
        const exact = run(metrics.peakMemory)
        const below = run(metrics.peakMemory - 1)
        for (const name of [...order, ...order]) {
          const result = exact.callWithMetrics(name, args(name))
          if (name === target) {
            expect(result.metrics.peakMemory).toBe(metrics.peakMemory)
            expect(() => below.call(name, args(name))).toThrow(
              expect.objectContaining({ code: "MEMORY_LIMIT" })
            )
          } else {
            expect(below.call(name, args(name))).toEqual(result.value)
          }
        }
      }
    }
  )

  it("keeps valid descendants of boundary-unsafe constants reusable", () => {
    const source = `
      const MIXED = {
        data: { items: [1, 2, 3], omitted: undefined },
        closure: () => 42,
        badArray: [undefined],
        badNumber: 1 / 0,
      }
      export function mixed() { return MIXED }
      export function array() { return MIXED.badArray }
      export function number() { return MIXED.badNumber }
      export function answer() { return MIXED.closure() }
      export function data() { return MIXED.data }
      export function items() { return MIXED.data.items }
    `
    const fresh = compile(source)
    const warm = compile(source)
    const earlier = warm.call("items")
    expect(fresh.callWithMetrics("data")).toEqual(warm.callWithMetrics("data"))
    expect((warm.call("data") as { items: Arg }).items).toBe(earlier)
    expect(warm.call("data")).toEqual({ items: [1, 2, 3] })
    expect(warm.call("answer")).toBe(42)
    for (const [name, code] of [
      ["mixed", "UNSAFE_DATA"],
      ["array", "UNSAFE_DATA"],
      ["number", "NON_FINITE_NUMBER"],
    ] as const) {
      expect(() => warm.call(name)).toThrow(expect.objectContaining({ code }))
    }
  })

  it("keeps module initialization within its original budget with shared children", () => {
    const shared = Array(8).fill("EMPTY").join(", ")
    const program = compile(
      `
      const EMPTY = []
      const SHARED = [${shared}]
      export function shared() { return SHARED }
      `,
      { limits: { maxMemory: 14 } }
    )
    const value = program.call("shared") as readonly Arg[]
    expect(value).toEqual(Array.from({ length: 8 }, () => []))
    expect(value[0]).toBe(value[7])
  })
})
