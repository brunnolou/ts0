/// <reference lib="dom" />
/// <reference lib="es2024.promise" />

import { expect, expectTypeOf, it, vi } from "vitest"
import {
  compileAsync,
  type AsyncProgram,
  type MemoryEffectContext,
} from "../src/async.js"
import type { DurableEffectContext } from "../src/durable.js"
import { compile, currentCallSpan, Ts0Error } from "../src/index.js"
import * as journal from "../src/task-journal.js"

vi.mock("../src/task-journal.js", { spy: true })

const source = `
  import { effect } from "host"
  export async function run(x) {
    const first = await effect(x)
    return await effect(first)
  }
`

it.each([false, true])(
  "charges for resetting switch slots (task: %s)",
  async (task) => {
    const compileProgram = task ? compileAsync : compile
    const code = (firstCase: string) => `
    export ${task ? "async " : ""}function select(choice) {
      switch (choice) {
        case 1: ${firstCase}
        default: return 0
      }
    }
  `
    // An unselected case still contributes both declared slots to the switch.
    const baseline = await compileProgram(code("return 1")).callWithMetrics(
      "select",
      [0]
    )
    const source = code('const label = "draft"; const step = 1; return step')
    const maxFuel = baseline.metrics.fuelUsed + 2
    const program = compileProgram(source, { limits: { maxFuel } })
    expect(await program.callWithMetrics("select", [0])).toMatchObject({
      value: 0,
      metrics: { fuelUsed: maxFuel },
    })
    const limited = compileProgram(source, { limits: { maxFuel: maxFuel - 1 } })
    await expect(async () => limited.call("select", [0])).rejects.toMatchObject(
      {
        code: "FUEL_EXCEEDED",
      }
    )
  }
)

it("keeps async effects function-only even when JSX syntax is enabled", () => {
  const effects = { host: { effect: "Panel" } }
  expect(() =>
    compileAsync(source, {
      jsx: true,
      // @ts-expect-error Async effects require callable handlers.
      effects,
    })
  ).toThrow(
    expect.objectContaining({
      code: "INVALID_INPUT",
      message: 'Effect "effect" from "host" must be a function.',
    })
  )
})

it.each([false, true])(
  "rejects with the original handler failure (promise %s)",
  async (asyncEffect) => {
    const reason = { denied: true }
    const handler = vi.fn(() => {
      if (asyncEffect) {
        return Promise.reject(reason)
      }
      throw reason
    })
    const program = compileAsync(source, {
      effects: { host: { effect: handler } },
    })
    await expect(program.call("run", [1])).rejects.toBe(reason)
    expect(handler).toHaveBeenCalledTimes(1)
  }
)

it("rejects with an already aborted signal reason before invoking an effect", async () => {
  const effect = vi.fn(() => 1)
  const program = compileAsync(source, { effects: { host: { effect } } })
  const reason = { aborted: true }
  await expect(
    program.call("run", [1], { signal: AbortSignal.abort(reason) })
  ).rejects.toBe(reason)
  expect(effect).not.toHaveBeenCalled()
})

it("rejects during a wait and ignores a late reply", async () => {
  const controller = new AbortController()
  const gate = Promise.withResolvers<number>()
  const effect = vi.fn(() => gate.promise)
  const program = compileAsync(source, { effects: { host: { effect } } })
  const active = program.call("run", [1], { signal: controller.signal })
  expect(effect).toHaveBeenCalledTimes(1)
  const reason = Error("cancelled")
  controller.abort(reason)
  await expect(active).rejects.toBe(reason)
  gate.resolve(2)
  await gate.promise
  expect(effect).toHaveBeenCalledTimes(1)
})

it("checks the effect cap before dispatching another effect", async () => {
  const effect = vi.fn(() => 1)
  const program = compileAsync(source, {
    effects: { host: { effect } },
    limits: { maxEffects: 1 },
  })
  const result = program.call("run", [1])
  await expect(result).rejects.toBeInstanceOf(Ts0Error)
  await expect(result).rejects.toMatchObject({
    code: "EFFECT_LIMIT",
    category: "limit",
  })
  expect(effect).toHaveBeenCalledTimes(1)
})

it.each([
  {
    code: "FUEL_EXCEEDED",
    limits: { maxFuel: 30 },
    body: "for (const n of [1, 2, 3, 4, 5]) { await effect(n) }",
    reply: 1,
  },
  {
    code: "MEMORY_LIMIT",
    limits: { maxMemory: 128 },
    body: "return await effect(1)",
    reply: "x".repeat(256),
  },
  {
    code: "STACK_OVERFLOW",
    limits: {},
    body: "await effect(1); return recurse()",
    reply: 1,
  },
])(
  "uses a single ledger across awaits for $code",
  async ({ code, limits, body, reply }) => {
    const effect = vi.fn(() => reply)
    const program = compileAsync(
      `
    import { effect } from "host"
    function recurse() { return recurse() }
    export async function run() { ${body} }
  `,
      { effects: { host: { effect } }, limits }
    )
    await expect(program.call("run")).rejects.toMatchObject({ code })
    expect(effect).toHaveBeenCalled()
  }
)

it("interleaves calls with independent occurrence indexes and synchronous entry", async () => {
  const first = Promise.withResolvers<number>()
  const second = Promise.withResolvers<number>()
  const controller = new AbortController()
  const sync = compile("export function view() { return 7 }")
  const trace: [number, unknown][] = []
  const program = compileAsync(source, {
    effects: {
      host: {
        effect(context, value) {
          expect(Object.keys(context)).toEqual(["index", "signal"])
          expect(sync.call("view")).toBe(7)
          expect(context.signal).toBe(
            value === 1 || value === 10 ? controller.signal : undefined
          )
          trace.push([context.index, value])
          if (context.index === 0) {
            return value === 1 ? first.promise : second.promise
          }
          return Number(value) + 1
        },
      },
    },
  })
  const a = program.call("run", [1], { signal: controller.signal })
  const b = program.call("run", [2])
  expect(sync.call("view")).toBe(7)
  second.resolve(20)
  await expect(b).resolves.toBe(21)
  first.resolve(10)
  await expect(a).resolves.toBe(11)
  expect(trace).toEqual([
    [0, 1],
    [0, 2],
    [1, 20],
    [1, 10],
  ])
})

it("rejects async entry from a root import and allows it from an effect", async () => {
  const leaf = compileAsync("export async function run() { return 1 }")
  const root = compile(
    'import { go } from "host"; export function run() { go() }',
    {
      imports: {
        host: {
          go() {
            nested = leaf.call("run")
          },
        },
      },
    }
  )
  let nested: Promise<unknown> | undefined
  root.call("run")
  await expect(nested).rejects.toMatchObject({ code: "REENTRY_FORBIDDEN" })
  const program = compileAsync(source, {
    effects: { host: { effect: () => leaf.call("run") as Promise<number> } },
  })
  await expect(program.call("run", [1])).resolves.toBe(1)
})

it("lets an effect compile and call programs before its first await", async () => {
  const program = compileAsync(source, {
    effects: {
      host: {
        effect(_context, value) {
          const sync = compile("export function add(x) { return x + 1 }")
          const task = compileAsync(
            'import { twice } from "math"; export async function run(x) { return await twice(x) }',
            { effects: { math: { twice: (_inner, x) => Number(x) * 2 } } }
          )
          const pending = task.call("run", [sync.call("add", [value])])
          return pending as Promise<number>
        },
      },
    },
  })
  // (1 + 1) * 2 = 4, then (4 + 1) * 2 = 10.
  await expect(program.call("run", [1])).resolves.toBe(10)
})

it.each([false, true])(
  "keeps the effect's call site after a nested host import (throws: %s)",
  async (throws) => {
    const text = [
      'import { effect } from "host"',
      "export async function run() {",
      "  return await effect()",
      "}",
    ].join("\n")
    const marker = new Error("inner")
    let inner: ReturnType<typeof currentCallSpan>
    const nested = compile(
      'import { read } from "data"\nexport function view() { return read() }',
      {
        imports: {
          data: {
            read: () => {
              inner = currentCallSpan()
              if (throws) {
                throw marker
              }
              return 1
            },
          },
        },
      }
    )
    let before: ReturnType<typeof currentCallSpan>
    let after: ReturnType<typeof currentCallSpan>
    let caught: unknown
    const program = compileAsync(text, {
      effects: {
        host: {
          effect() {
            before = currentCallSpan()
            try {
              return nested.call("view")
            } catch (error) {
              caught = error
              return 2
            } finally {
              after = currentCallSpan()
            }
          },
        },
      },
    })
    await expect(program.call("run")).resolves.toBe(throws ? 2 : 1)
    expect(before).toMatchObject({ line: 3 })
    expect(inner).toMatchObject({ line: 2 })
    expect(inner).not.toBe(before)
    expect(after).toBe(before)
    expect(caught).toBe(throws ? marker : undefined)
    expect(currentCallSpan()).toBeUndefined()
  }
)

it("still rejects entry from a root import during an effect's nested call", async () => {
  const leaf = compile("export function view() { return 7 }")
  const root = compile(
    'import { go } from "host"; export function run() { return go() }',
    { imports: { host: { go: () => leaf.call("view") } } }
  )
  const program = compileAsync(source, {
    effects: { host: { effect: () => root.call("run") } },
  })
  await expect(program.call("run", [1])).rejects.toMatchObject({
    code: "REENTRY_FORBIDDEN",
  })
  expect(leaf.call("view")).toBe(7)
})

it("rejects guest errors as Ts0Error and avoids the journal codec", async () => {
  const codecs = (
    [
      "decodeValue",
      "encodeValue",
      "encodeValues",
      "readHistory",
      "recordBytes",
      "terminalReserve",
    ] as const
  ).map((name) => vi.mocked(journal[name]).mockClear())
  try {
    const options = { effects: { host: { effect: () => null } } }
    const program = compileAsync(source, options)
    await expect(program.callWithMetrics("run", [1])).resolves.toMatchObject({
      value: null,
      metrics: { committedEffects: 2 },
    })
    const bad = compileAsync(
      `
      import { effect } from "host"
      export async function run() { const value = await effect(); return value.x }
    `,
      options
    )
    await expect(bad.call("run")).rejects.toBeInstanceOf(Ts0Error)
    for (const codec of codecs) {
      expect(codec).not.toHaveBeenCalled()
    }
  } finally {
    codecs.forEach((spy) => spy.mockClear())
  }
})

it("types memory context without durable-only fields", () => {
  expectTypeOf<keyof AsyncProgram>().toEqualTypeOf<
    "call" | "callWithMetrics" | "exports"
  >()
  expect(
    Object.keys(compileAsync("export async function go() {}")).sort()
  ).toEqual(["call", "callWithMetrics", "exports"])
  expectTypeOf<keyof MemoryEffectContext>().toEqualTypeOf<"index" | "signal">()
  expectTypeOf<keyof DurableEffectContext>().toEqualTypeOf<
    "index" | "signal" | "runId" | "key" | "pending"
  >()
})
