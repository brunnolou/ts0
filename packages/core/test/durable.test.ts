/// <reference lib="dom" />
/// <reference lib="es2024.promise" />

import ts from "typescript"
import { describe, expect, it, vi } from "vitest"
import * as budgets from "../src/budget.js"
import { createBudget } from "../src/budget.js"
import {
  compileAsync,
  type Effect,
  type AsyncProgram,
  type AsyncCompileOptions,
  type EffectContext,
} from "../src/async.js"
import {
  createRun,
  DurableError,
  runDurable,
  type DurableEffectContext,
  type RunOptions,
} from "../src/durable.js"
import { resolveLimits } from "../src/errors.js"
import {
  compile,
  currentCallSpan,
  Ts0Error,
  type Arg,
  type Data,
} from "../src/index.js"
import { bindTask } from "../src/task-front.js"
import { startTask } from "../src/vm-task.js"
import {
  asyncDifferentialSource,
  asyncDifferentialInput,
  asyncDifferentialHost,
} from "./helpers/async-differential-case.js"

vi.mock("../src/budget.js", { spy: true })

const owner = { runId: "tenant-1:run-a", scope: "principal:policy:v1" }
const source = `
  import { effect as run } from "host"
  export async function task(input) { return await run(input) }
  export async function other(input) { return await run(input) }
`

it("refuses a foreign program before creating or reading a journal", async () => {
  const foreign = {
    ...compileAsync(source, { effects: { host: { effect: () => 1 } } }),
  }
  const append = vi.fn(async () => true)
  let createError: unknown
  try {
    createRun(foreign, "task", [], owner)
  } catch (error) {
    createError = error
  }
  expect(createError).toBeInstanceOf(DurableError)
  expect(createError).toMatchObject({ code: "TASK_INPUT" })
  await expect(
    runDurable(foreign, { ...owner, journal: "invalid", append })
  ).rejects.toEqual(createError)
  expect(append).not.toHaveBeenCalled()
})

function durableContext(context: EffectContext): DurableEffectContext {
  if (!("runId" in context)) {
    throw new Error("Expected a durable effect context.")
  }
  return context
}

function prepare(effect: Effect, text = source) {
  return compileAsync(text, { effects: { host: { effect } } })
}

function store(text: string) {
  const records = JSON.parse(text) as unknown[]
  const state = {
    records,
    append: async ({
      runId,
      expectedPosition,
      record,
    }: Parameters<RunOptions["append"]>[0]) => {
      expect(runId).toBe(owner.runId)
      if (expectedPosition !== records.length - 1) {
        return false
      }
      records.push(record)
      return true
    },
    get text() {
      return JSON.stringify(records)
    },
  }
  return state
}

function activate(
  task: AsyncProgram,
  saved: ReturnType<typeof store>,
  options?: Partial<RunOptions>
) {
  return runDurable(task, {
    ...owner,
    journal: saved.text,
    append: saved.append,
    ...options,
  })
}

it("reports the effect's executed call site and clears it before suspension", async () => {
  const text = [
    'import { effect as run } from "host"',
    "export async function task(input) {",
    "  if (input) return await run(1)",
    "  return await run(2)",
    "}",
  ].join("\n")
  const spans: ReturnType<typeof currentCallSpan>[] = []
  let ready = false
  const program = prepare(async (context, value) => {
    const span = currentCallSpan()
    spans.push(span)
    expect(Object.isFrozen(span)).toBe(true)
    expect(currentCallSpan()).toBe(span)
    await Promise.resolve()
    expect(currentCallSpan()).toBeUndefined()
    return "runId" in context && !ready ? context.pending : value
  }, text)

  await expect(program.call("task", [true])).resolves.toBe(1)
  expect(currentCallSpan()).toBeUndefined()
  const saved = store(createRun(program, "task", [false], owner))
  expect((await activate(program, saved)).status).toBe("suspended")
  ready = true
  expect(await activate(program, saved)).toMatchObject({
    status: "done",
    value: 2,
  })
  expect(currentCallSpan()).toBeUndefined()
  expect(spans).toEqual([
    { line: 3, column: 27 },
    { line: 4, column: 16 },
    { line: 4, column: 16 },
  ])
})

it("records the same effect limit diagnostic as the in-memory call", async () => {
  const effect = vi.fn(() => 1)
  const program = compileAsync(
    `
    import { effect } from "host"
    export async function task() {
      await effect(1)
      return await effect(2)
    }
  `,
    {
      effects: { host: { effect } },
      limits: { maxEffects: 1 },
    }
  )
  const memoryError = await program
    .call("task")
    .catch((error: unknown) => error)
  if (!(memoryError instanceof Ts0Error)) {
    throw new Error("Expected an in-memory Ts0Error.")
  }
  expect(memoryError.code).toBe("EFFECT_LIMIT")
  expect(effect).toHaveBeenCalledTimes(1)
  effect.mockClear()

  const saved = store(createRun(program, "task", [], owner))
  const outcome = await activate(program, saved)
  expect(outcome).toMatchObject({
    status: "failed",
    terminal: true,
    error: {
      code: memoryError.code,
      message: memoryError.message,
      span: memoryError.span,
    },
    metrics: { committedEffects: 1 },
  })
  expect(effect).toHaveBeenCalledTimes(1)
  expect((saved.records.at(-1) as unknown[]).slice(0, 3)).toEqual([
    "failed",
    "EFFECT_LIMIT",
    memoryError.message,
  ])
})

function byValue(value: Arg): Arg {
  if (value === null || typeof value !== "object") {
    return value
  }
  if (Array.isArray(value)) {
    return value.map((child) => byValue(child) as Data)
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [key, byValue(child)])
  ) as Data
}

async function oracle(
  text: string,
  input: Arg,
  effects: Record<string, Effect>
): Promise<unknown> {
  const script = ts.transpileModule(text, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  }).outputText
  const exports: { task?: (value: Arg) => Promise<unknown> } = {}
  const pending = Object.freeze({}) as DurableEffectContext["pending"]
  let index = 0
  const imports = Object.fromEntries(
    Object.entries(effects).map(([name, effect]) => [
      name,
      async (...args: readonly Arg[]) => {
        const current = index++
        return byValue(
          (await effect(
            {
              ...owner,
              index: current,
              key: `${owner.runId}:${current}`,
              pending,
            },
            ...args.map(byValue)
          )) as Arg
        )
      },
    ])
  )
  new Function("exports", "require", script)(exports, () => imports)
  return exports.task!(byValue(input))
}

describe("replay through every acknowledged prefix", () => {
  const text = asyncDifferentialSource
  const input = asyncDifferentialInput

  it.each([false, true])(
    "preserves the result or first error and host prefix (failure %s)",
    async (fails) => {
      function setup() {
        const { trace, effects } = asyncDifferentialHost(fails)
        return {
          task: compileAsync(text, { effects: { host: effects } }),
          trace,
          effects,
        }
      }

      const native = setup()
      const live = setup()
      const original = createRun(live.task, "task", input, owner)
      const uninterrupted = store(original)
      const result = await activate(live.task, uninterrupted)
      if (fails) {
        await expect(
          oracle(text, input[0], native.effects)
        ).rejects.toBeInstanceOf(TypeError)
        expect(result).toMatchObject({
          status: "failed",
          terminal: true,
          error: { code: "TYPE_ERROR", span: { line: 8 } },
        })
      } else {
        const value = await oracle(text, input[0], native.effects)
        expect(result).toMatchObject({ status: "done", value })
      }
      expect(live.trace).toStrictEqual(native.trace)
      const memory = setup()
      if (fails) {
        const ledger = vi.mocked(budgets.createBudget)
        ledger.mockClear()
        try {
          if (result.status !== "failed") {
            throw new Error("Expected the durable guest to fail.")
          }
          await expect(
            memory.task.callWithMetrics("task", input)
          ).rejects.toMatchObject(result.error)
          expect(ledger).toHaveBeenCalledTimes(1)
          expect(ledger.mock.results[0]?.value).toMatchObject({
            fuelUsed: result.metrics.fuelUsed,
            peakMemory: result.metrics.peakMemory,
          })
          expect(memory.trace).toHaveLength(result.metrics.committedEffects)
        } finally {
          ledger.mockClear()
        }
      } else {
        if (result.status !== "done") {
          throw new Error("Expected the durable guest to finish.")
        }
        expect(await memory.task.callWithMetrics("task", input)).toEqual({
          value: result.value,
          metrics: result.metrics,
        })
      }
      expect(memory.trace).toStrictEqual(live.trace)
      const replies = uninterrupted.records.length - 2
      for (let k = 0; k <= replies; k++) {
        const first = setup()
        const controller = new AbortController()
        const prefix = store(original)
        if (k === 0) {
          controller.abort("cut")
        }
        await expect(
          activate(first.task, prefix, {
            signal: controller.signal,
            append: async (write) => {
              const ok = await prefix.append(write)
              if (write.expectedPosition + 1 === k) {
                controller.abort("cut")
              }
              return ok
            },
          })
        ).resolves.toMatchObject({
          status: "failed",
          terminal: false,
          error: { code: "TASK_ABORTED" },
        })
        expect(prefix.records).toHaveLength(k + 1)

        const second = setup()
        const resumed = await activate(second.task, store(prefix.text))
        expect(resumed).toStrictEqual(result)
        expect([...first.trace, ...second.trace]).toStrictEqual(live.trace)
      }
    }
  )
})

describe.each(["pure", "read", "write"] as const)(
  "%s effect crash windows",
  (kind) => {
    it.each([
      "before",
      "before-reply",
      "after-effect",
      "after-commit",
      "after-ack",
    ] as const)("%s", async (cut) => {
      const ids: string[] = []
      let version = 10
      let writes = 0
      const receipts = new Map<string, number>()
      const handler: Effect = (ctx, input) => {
        ids.push(durableContext(ctx).key)
        expect(input).toBe(4)
        if (kind === "pure") {
          return 5
        }
        if (kind === "read") {
          return version
        }
        let value = receipts.get(durableContext(ctx).key)
        if (value === undefined) {
          value = ++writes
          receipts.set(durableContext(ctx).key, value)
        }
        return value
      }
      const controller = new AbortController()
      const reply = Promise.withResolvers<Data | void>()
      const initial = prepare((context, ...args) => {
        const value = handler(context, ...args)
        if (cut === "before-reply") {
          controller.abort("effect dispatched")
          return reply.promise
        }
        return value
      })
      const saved = store(createRun(initial, "task", [4], owner))
      let appended = false
      if (cut === "before") {
        controller.abort()
      }
      const first = await activate(initial, saved, {
        signal: controller.signal,
        append(write) {
          appended = true
          if (cut === "after-ack") {
            const ack = Promise.withResolvers<boolean>()
            void saved.append(write).then((committed) => {
              ack.resolve(committed)
              queueMicrotask(() => controller.abort("append acknowledged"))
            })
            return ack.promise
          }
          return (async () => {
            if (cut === "after-commit") {
              await saved.append(write)
            }
            throw new Error("lost acknowledgement")
          })()
        },
      })
      expect(first).toMatchObject({ status: "failed", terminal: false })
      if (cut === "before-reply") {
        expect(appended).toBe(false)
        reply.resolve(99)
      }
      version = 20
      const final = await activate(prepare(handler), saved)
      expect(final).toMatchObject({
        status: "done",
        value:
          kind === "pure"
            ? 5
            : kind === "write"
              ? 1
              : cut === "after-commit" || cut === "after-ack"
                ? 10
                : 20,
      })
      expect(ids).toEqual(
        Array(cut === "before-reply" || cut === "after-effect" ? 2 : 1).fill(
          `${owner.runId}:0`
        )
      )
      expect(writes).toBe(kind === "write" ? 1 : 0)
      if (final.status !== "done") {
        throw new Error("Expected the durable guest to finish.")
      }
      const logicalCalls: [number, Arg][] = []
      const memory = prepare((context, input) => {
        logicalCalls.push([context.index, input])
        // The memory call consumes the reply selected by the resumed run.
        return final.value
      })
      expect(await memory.callWithMetrics("task", [4])).toStrictEqual({
        value: final.value,
        metrics: final.metrics,
      })
      expect(logicalCalls).toEqual([[0, 4]])
    })
  }
)

it("snapshots exact source, export, canonical input, grants, settings, limits, and both versions", async () => {
  let invoked = 0
  const effect = () => ++invoked
  const options = { effects: { host: { effect } } }
  const task = compileAsync(source, options)
  const saved = store(createRun(task, "task", [-0], owner))
  for (const [compiler, config, code] of [
    [source + "\n", options, "JOURNAL_SOURCE"],
    [
      source,
      { effects: { host: { ...options.effects.host, extra: effect } } },
      "JOURNAL_EFFECTS",
    ],
    [source, { ...options, jsx: true }, "JOURNAL_SETTINGS"],
    [source, { ...options, limits: { maxFuel: 8_000 } }, "JOURNAL_LIMITS"],
  ] as const) {
    await expect(
      activate(compileAsync(compiler, config), saved)
    ).rejects.toMatchObject({ code })
  }
  for (const [field, replacement, code] of [
    [3, "missing", "JOURNAL_EXPORT"],
    [4, [["invalid-tag"]], "JOURNAL_INPUT"],
    [4, null, "JOURNAL_INPUT"],
  ] as const) {
    const [header] = JSON.parse(saved.text) as [unknown[]]
    header[field] = replacement
    await expect(
      activate(task, saved, { journal: JSON.stringify([header]) })
    ).rejects.toMatchObject({ code })
  }
  for (const [field, version, code] of [
    [0, 999, "JOURNAL_FORMAT"],
    [1, 4, "JOURNAL_ENGINE"],
  ] as const) {
    const [header] = JSON.parse(saved.text) as [number[]]
    header[field] = version
    await expect(
      activate(task, saved, { journal: JSON.stringify([header]) })
    ).rejects.toMatchObject({ code })
  }
  for (const [override, code] of [
    [{ scope: "another" }, "JOURNAL_SCOPE"],
    [{ runId: "another" }, "JOURNAL_RUN"],
  ] as const) {
    await expect(activate(task, saved, override)).rejects.toMatchObject({
      code,
    })
  }
  expect(() =>
    compileAsync(source, {
      ...options,
      implicitImports: {},
    } as AsyncCompileOptions)
  ).toThrow()
  expect(invoked).toBe(0)
})

it("selects the export and canonical arguments from the authorized manifest", async () => {
  // Use Object.is via a host capability to distinguish -0 without
  // producing a non-finite guest number.
  const pinned = prepare(
    (_ctx, ...args) => args[0] === undefined && Object.is(args[1], -0),
    `import { effect } from "host"
     export async function task() { return false }
     export async function selected(a, b) { return await effect(a, b) }`
  )
  const saved = store(createRun(pinned, "selected", [undefined, -0], owner))
  await expect(activate(pinned, saved)).resolves.toMatchObject({
    status: "done",
    value: true,
  })
})

it("refuses a Unicode-sensitive resume from a different host runtime scope", async () => {
  const calls: string[] = []
  const task = compileAsync(
    `
    import { checkpoint, changed } from "host"
    export async function task(text) {
      await checkpoint()
      if (text !== text.toUpperCase()) { return await changed() }
      return 0
    }
  `,
    {
      effects: {
        host: {
          checkpoint() {
            calls.push("checkpoint")
          },
          changed() {
            calls.push("changed")
            return 1
          },
        },
      },
    }
  )
  const scope = "node22:Unicode16:build1"
  const saved = store(createRun(task, "task", ["\uA7CF"], { ...owner, scope }))
  const controller = new AbortController()
  await activate(task, saved, {
    scope,
    signal: controller.signal,
    async append(write) {
      const accepted = await saved.append(write)
      controller.abort()
      return accepted
    },
  })
  await expect(
    activate(task, saved, { scope: "node24:Unicode17:build1" })
  ).rejects.toMatchObject({
    code: "JOURNAL_SCOPE",
  })
  expect(calls).toEqual(["checkpoint"])
  expect(saved.records).toHaveLength(2)
})

it.each([
  "function helper() { return run(1) } export async function task() { return helper() }",
  "export async function task() { return [1].map(n => run(n)) }",
  "export async function task() { return run(1) }",
  "export async function task() { return 1 + await run(1) }",
  "export async function task() { return await run?.(1) }",
  "export async function task() { return await run(1).x }",
  "export async function task() { return (await run(1)).x }",
  "export async function task() { return await run(await run(1)) }",
  "export async function task() { return [1].map(n => { return await run(n) }) }",
  "export async function task() { return await (await run(1)) }",
])("rejects host calls outside a whole awaited task statement", (body) => {
  expect(() =>
    prepare(() => 1, `import { effect as run } from "host"; ${body}`)
  ).toThrow()
})

it.each([
  "function id(x) { return x } function helper() { return (await id)(7) } export async function task() { return helper() }",
  "function id(x) { return x } export async function task() { return (await id)(7) }",
  "export async function task() { return (await Math).abs(-7) }",
  "export async function task() { return await (await run)(7) }",
])("rejects await attached to a parenthesized call or member base", (body) => {
  expect(() =>
    prepare(() => 1, `import { effect as run } from "host"; ${body}`)
  ).toThrow(expect.objectContaining({ code: "DISALLOWED_SYNTAX" }))
})

const repair = "`const result = await f(...)`, then use `result`"
const onlyTask =
  "Only an exported task may be async: `export async function name(...)` or `export const name = async (...) => { ... }`."

it.each([
  ["return 1 + await run(1)", "DISALLOWED_SYNTAX", "Move this await"],
  ["if (!await run(1)) { return 1 }", "DISALLOWED_SYNTAX", "Move this await"],
  ["return (await run(1)).x", "DISALLOWED_SYNTAX", "Move this await"],
  ["const ok = !await run(1)", "DISALLOWED_SYNTAX", "Move this await"],
  ["return await run(1).x", "DISALLOWED_SYNTAX", "Await a direct call"],
  ["return await id(1)", "DISALLOWED_CALL", "Await only a direct call"],
  [
    "return [1].map(n => { return await run(n) })",
    "DISALLOWED_SYNTAX",
    "Await only in the exported async task, not in helpers or callbacks",
  ],
])("names the repair for a misplaced await: %s", (body, code, prefix) => {
  const text = `import { effect as run } from "host"; function id(x) { return x } export async function task() { ${body} }`
  const error = (() => {
    try {
      prepare(() => 1, text)
    } catch (caught) {
      return caught
    }
    throw new Error("Expected a compile error.")
  })()
  expect(error).toMatchObject({ code })
  const { message } = error as Ts0Error
  expect(message.startsWith(prefix)).toBe(true)
  expect(message.endsWith(`: ${repair}.`)).toBe(true)
})

it("asks for an async task export in memory and durable runs", async () => {
  const program = prepare(() => 1, "export function task() { return 1 }")
  const missing = {
    code: "MISSING_EXPORT",
    message: "Export an async task: export async function name(...) { ... }.",
  }
  await expect(program.call("task", [])).rejects.toMatchObject(missing)
  expect(() => createRun(program, "task", [], owner)).toThrow(
    expect.objectContaining(missing)
  )
})

it.each(["return run(1)", "const r = run(1)", "return id({ value: run(1) })"])(
  "names the effect a call does not await: %s",
  (body) => {
    expect(() =>
      prepare(
        () => 1,
        `import { effect as run } from "host"; function id(x) { return x } export async function task() { ${body} }`
      )
    ).toThrow(
      expect.objectContaining({
        code: "DISALLOWED_CALL",
        message:
          "`run` is an effect: await it as its own statement: `const r = await run(...)`, then use `r`.",
      })
    )
  }
)

it.each([
  "const helper = async () => 1; export async function task() { return 1 }",
  "export async function task() { const helper = async (x) => x; return 1 }",
  "export async function task() { [1].map(async (x): Promise<number> => x); return 1 }",
  "async function task() { return 1 }",
])("rejects an async function that is not an exported task: %s", (text) => {
  expect(() => prepare(() => 1, text)).toThrow(
    expect.objectContaining({
      code: "DISALLOWED_SYNTAX",
      message: expect.stringMatching(/^Only an exported task may be async: /),
    })
  )
})

it("points an async callback to for...of", () => {
  expect(() =>
    prepare(
      () => 1,
      `import { effect as run } from "host"
      export async function task() { return [1].map(async (x) => await run(x)) }`
    )
  ).toThrow(
    expect.objectContaining({
      message: `${onlyTask} Loop with \`for...of\` in the task body instead of an async callback.`,
    })
  )
})

it.each([
  "export const task: (x: number) => Promise<number> = async (x) => await run(x)",
  "export const task: Task = async x => { return await run(x) }",
])("accepts a typed async arrow export: %s", async (text) => {
  const task = prepare(
    (_context, value) => Number(value) + 1,
    `import { effect as run } from "host"; type Task = (x: number) => Promise<number>; ${text}`
  )
  expect(task.exports).toEqual(["task"])
  await expect(task.call("task", [1])).resolves.toBe(2)
})

it("accepts a return type on an exported async arrow", async () => {
  const program = prepare(
    () => 1,
    "export const task = async (x: number): Promise<number> => x"
  )
  await expect(program.call("task", [2])).resolves.toBe(2)
})

it("keeps the sync await diagnostic for the root compiler", () => {
  expect(() => compile("export function f(x) { return !await x }")).toThrow(
    expect.objectContaining({
      code: "DISALLOWED_SYNTAX",
      message: '"await" is not supported.',
    })
  )
})

const dynamicImport =
  'Dynamic import is not supported; import named values at the top of the file: import { name } from "module".'

it.each([
  [
    'export async function task() { const m = await import("x"); return m }',
    dynamicImport,
  ],
  [
    'export async function task() { const m = import("x"); return m }',
    dynamicImport,
  ],
  ['export async function task() { import("x"); return 1 }', dynamicImport],
  [
    "export async function task() { return import.meta }",
    '"import.meta" is not supported.',
  ],
])("names the repair for an import expression: %s", (text, message) => {
  expect(() => prepare(() => 1, text)).toThrow(
    expect.objectContaining({
      code: "DISALLOWED_SYNTAX",
      message,
      span: { line: 1, column: text.indexOf("import") + 1 },
    })
  )
})

it.each([
  ['export function f() { const m = import("x"); return m }', dynamicImport],
  ['import("x")\nexport function f() { return 1 }', dynamicImport],
  [
    "import.meta\nexport function f() { return 1 }",
    '"import.meta" is not supported.',
  ],
])(
  "names the repair for an import expression in the root compiler: %s",
  (text, message) => {
    expect(() => compile(text)).toThrow(
      expect.objectContaining({
        code: "DISALLOWED_SYNTAX",
        message,
        span: { line: 1, column: text.indexOf("import") + 1 },
      })
    )
  }
)

it.each([
  [
    "export const task = async (x) => { const y = await run(x); return await run(y + 1) }",
    "export async function task(x) { const y = await run(x); return await run(y + 1) }",
  ],
  [
    "export const task = async x => await run(x)",
    "export async function task(x) { return await run(x) }",
  ],
])(
  "runs an async arrow export like its task function in memory and durably: %s",
  async (arrow, fn) => {
    const runs = []
    for (const body of [arrow, fn]) {
      const text = `import { effect as run } from "host"\n${body}`
      const effect = vi.fn((_context: EffectContext, x: Arg) => x)
      const task = prepare(effect, text)
      expect(task.exports).toEqual(["task"])
      const memory = await task.callWithMetrics("task", [2])
      const saved = store(createRun(task, "task", [2], owner))
      const controller = new AbortController()
      // Suspends after the first acknowledged effect, then resumes by replay.
      await expect(
        activate(task, saved, {
          signal: controller.signal,
          append: async (write) => {
            const ok = await saved.append(write)
            controller.abort("cut")
            return ok
          },
        })
      ).resolves.toMatchObject({ status: "failed", terminal: false })
      const durable = await activate(task, saved)
      expect(durable).toEqual({
        status: "done",
        value: memory.value,
        metrics: memory.metrics,
      })
      runs.push({
        memory,
        calls: effect.mock.calls.map((call) => call.slice(1)),
        records: saved.records.length,
      })
    }
    expect(runs[0]).toEqual(runs[1])
  }
)

it("names an async arrow task in the export map", () => {
  const task = prepare(
    () => 1,
    `import { effect as run } from "host"
    export const first = async () => { return await run(1) }
    export async function second() { return await run(2) }
    export const view = () => 1`
  )
  expect(task.exports).toEqual(["first", "second"])
})

it("keeps the root compiler sync-typed and preserves the runtime diagnostic", () => {
  const sync = compile(
    'import { effect } from "host"; export function task() { return effect() }',
    {
      // @ts-expect-error Promises are only valid through the optional effect declaration.
      imports: { host: { effect: async () => 1 } },
    }
  )
  expect(() => sync.call("task")).toThrow(
    expect.objectContaining({ code: "PROMISE_FORBIDDEN" })
  )
})

it("keeps synchronous identity, deterministic metrics, receiver, span and error behavior", () => {
  const text =
    'import { echo } from "x"; const row = { n: [1,2], gone: undefined }; export function go(){ return echo(row) }'
  const id = compile("export function id(x){return x}")
  let span: ReturnType<typeof currentCallSpan>
  const program = compile(text, {
    imports: {
      x: {
        echo(this: unknown, x) {
          expect(this).toBeUndefined()
          span = currentCallSpan()
          return x
        },
      },
    },
  })
  const first = program.callWithMetrics("go")
  expect(program.callWithMetrics("go")).toStrictEqual(first)
  expect(first.value).toEqual({ n: [1, 2] })
  expect(first.metrics).toMatchObject({ fuelUsed: 7, peakMemory: 11 })
  expect(id.call("id", [first.value])).toBe(first.value)
  expect(Object.isFrozen(first.value)).toBe(true)
  expect(Object.isFrozen((first.value as { n: Data }).n)).toBe(true)
  expect(span).toEqual({ line: 1, column: 99 })
  expect(currentCallSpan()).toBeUndefined()

  const marker = Error("sentinel")
  const broken = compile(text, {
    imports: {
      x: {
        echo() {
          throw marker
        },
      },
    },
  })
  let thrown: unknown
  try {
    broken.call("go")
  } catch (error) {
    thrown = error
  }
  expect(thrown).toBe(marker)
  let reads = 0
  const access = Object.defineProperty({}, "a", {
    enumerable: true,
    get() {
      reads++
      return 1
    },
  })
  expect(() => id.call("id", [access])).toThrow(
    expect.objectContaining({ code: "UNSAFE_DATA" })
  )
  expect(reads).toBe(0)
})

it("shares the active execution guard across both entries and releases it for effects", async () => {
  const view = compile("export function view() { return 7 }")
  const syncHost = compile(
    'import { call } from "host"; export function run() { return call() }',
    {
      imports: {
        host: {
          call: () => {
            compileAsync("export async function task() {}")
          },
        },
      },
    }
  )
  expect(() => syncHost.call("run")).toThrow(
    expect.objectContaining({ code: "REENTRY_FORBIDDEN" })
  )
  const result = Promise.withResolvers<Data>()
  const task = prepare(() => {
    expect(view.call("view")).toBe(7)
    return result.promise
  })
  const journal = store(createRun(task, "task", [], owner))
  const activation = activate(task, journal)
  expect(view.call("view")).toBe(7)
  result.resolve(7)
  expect(await activation).toMatchObject({ status: "done", value: 7 })
})

it("lets a durable effect compile and call programs before its first await", async () => {
  const task = prepare((_context, value) => {
    const sync = compile("export function add(x) { return x + 1 }")
    const nested = compileAsync(
      'import { twice } from "math"; export async function run(x) { return await twice(x) }',
      { effects: { math: { twice: (_inner, x) => Number(x) * 2 } } }
    )
    return nested.call("run", [sync.call("add", [value])]) as Promise<Data>
  })
  const journal = store(createRun(task, "task", [3], owner))
  expect(await activate(task, journal)).toMatchObject({
    status: "done",
    value: 8,
  })
})

it("finishes a zero-effect task and does not reopen a terminal run", async () => {
  const task = compileAsync("export async function task(x) { return { x } }")
  const saved = store(createRun(task, "task", [-0], owner))
  expect(saved.records).toHaveLength(1)
  const done = await activate(task, saved)
  expect(done).toMatchObject({ status: "done", value: { x: -0 } })
  expect(Object.isFrozen((done as { value: Arg }).value)).toBe(true)
  const append = async () => {
    throw new Error("must not reopen")
  }
  expect(await activate(task, saved, { append })).toStrictEqual(done)
})

it("meters a shared result tree before encoding the durable receipt", async () => {
  // A host that copies the result per reference spends 34 units for the two
  // rows. Charging the tree once refuses the receipt at 43, which the copy
  // alone would admit.
  const task = compileAsync(
    `export async function task() {
    const row = ["0123456789abcdef"]
    return [row, row]
  }`,
    { limits: { maxMemory: 43 } }
  )
  const saved = store(createRun(task, "task", [], owner))
  await expect(activate(task, saved)).resolves.toMatchObject({
    status: "failed",
    terminal: true,
    error: { code: "MEMORY_LIMIT" },
  })
  expect((saved.records[1] as unknown[]).slice(0, 2)).toEqual([
    "failed",
    "MEMORY_LIMIT",
  ])
})

it("fences stale append positions and keeps the accepted effect from being reissued", async () => {
  let calls = 0
  const task = prepare(() => ++calls)
  const saved = store(createRun(task, "task", [], owner))
  const initialText = saved.text
  await expect(
    activate(task, saved, {
      append: async (write) => {
        await saved.append(write)
        return false
      },
    })
  ).resolves.toMatchObject({
    status: "failed",
    terminal: false,
    error: { code: "TASK_APPEND_REFUSED" },
  })
  expect(saved.text).not.toBe(initialText)
  await expect(activate(task, saved)).resolves.toMatchObject({
    status: "done",
    value: 1,
  })
  expect(calls).toBe(1)
})

it("aborts a stuck append without waiting and never advances the guest", async () => {
  const task = prepare(() => 1)
  const saved = store(createRun(task, "task", [], owner))
  const entered = Promise.withResolvers<void>()
  const controller = new AbortController()
  const stuck = Promise.withResolvers<boolean>()
  const activation = activate(task, saved, {
    signal: controller.signal,
    append: () => {
      entered.resolve()
      return stuck.promise
    },
  })
  await entered.promise
  controller.abort("deadline")
  await expect(activation).resolves.toMatchObject({
    status: "failed",
    terminal: false,
    cause: "deadline",
    error: { code: "TASK_ABORTED" },
  })
  stuck.resolve(true)
  await Promise.resolve()
  expect(saved.records).toHaveLength(1)
})

it("keeps a rejection that was accepted before abort", async () => {
  const gate = Promise.withResolvers<Arg>()
  const error = { rejected: true }
  const task = prepare(() => gate.promise as Promise<Data>)
  const saved = store(createRun(task, "task", [], owner))
  const controller = new AbortController()
  const activation = activate(task, saved, { signal: controller.signal })
  gate.reject(error)
  queueMicrotask(() => controller.abort("later"))
  await expect(activation).resolves.toMatchObject({
    terminal: false,
    error: { code: "TASK_EFFECT_FAILED" },
    cause: error,
  })
  expect(saved.records).toHaveLength(1)
})

it.each(["throw", "child refusal"] as const)(
  "retries an effect after %s without writing a failure receipt",
  async (mode) => {
    const child = compileAsync("export async function child() { return 1 }")
    const childJournal = createRun(child, "child", [], {
      ...owner,
      runId: "child",
    })
    const providerError = new Error("Provider unavailable.")
    let calls = 0
    const task = prepare(() => {
      if (++calls > 1) {
        return 7
      }
      if (mode === "throw") {
        throw providerError
      }
      return Promise.resolve().then(async () => {
        await runDurable(child, {
          runId: "child",
          scope: "wrong",
          journal: childJournal,
          append: async () => true,
        })
      })
    })
    const saved = store(createRun(task, "task", [], owner))
    const first = await activate(task, saved)
    expect(first).toMatchObject({
      status: "failed",
      terminal: false,
      error: { code: "TASK_EFFECT_FAILED" },
    })
    if (first.status === "failed") {
      if (mode === "throw") {
        expect(first.cause).toBe(providerError)
      } else {
        expect(first.cause).toMatchObject({ code: "JOURNAL_SCOPE" })
      }
    }
    expect(saved.records).toHaveLength(1)
    await expect(activate(task, saved)).resolves.toMatchObject({
      status: "done",
      value: 7,
    })
    expect(calls).toBe(2)
  }
)

it("records engine-detected invalid effect output as terminal", async () => {
  const task = prepare(() => NaN)
  const saved = store(createRun(task, "task", [], owner))
  await expect(activate(task, saved)).resolves.toMatchObject({
    status: "failed",
    terminal: true,
    error: { code: "NON_FINITE_NUMBER" },
  })
  expect(saved.records).toHaveLength(2)
})

it("recovers a terminal acknowledgement lost after the final return", async () => {
  let invoked = 0
  const task = prepare(() => ++invoked)
  const saved = store(createRun(task, "task", [], owner))
  await expect(
    activate(task, saved, {
      append: async (write) => {
        const ok = await saved.append(write)
        if (write.record[0] === "done") {
          throw new Error("lost terminal acknowledgement")
        }
        return ok
      },
    })
  ).resolves.toMatchObject({
    status: "failed",
    terminal: false,
    error: { code: "TASK_STORAGE" },
  })
  await expect(activate(task, saved)).resolves.toMatchObject({
    status: "done",
    value: 1,
  })
  expect(invoked).toBe(1)
})

it("snapshots a reply before a later reaction, and copies even engine-owned input", async () => {
  const row = { n: 1 }
  const task = prepare((_ctx, arg) => {
    expect(arg).toEqual({ n: 9 })
    return Promise.resolve(row)
  })
  const sync = compile("export function value() { return { n: 9 } }")
  const input = [sync.call("value")]
  const saved = store(createRun(task, "task", input, owner))
  const activation = activate(task, saved)
  queueMicrotask(() => {
    row.n = 2
  })
  await expect(activation).resolves.toMatchObject({
    status: "done",
    value: { n: 1 },
  })
  await expect(activate(task, saved)).resolves.toMatchObject({
    status: "done",
    value: { n: 1 },
  })
})

it.each([false, true])(
  "presents a stable suspension key before and after restart (async %s)",
  async (asyncReply) => {
    const calls: string[] = []
    let answer: boolean | undefined
    const effect: Effect = (ctx) => {
      calls.push(durableContext(ctx).key)
      const reply = answer ?? durableContext(ctx).pending
      return asyncReply ? Promise.resolve(reply) : reply
    }
    const task = prepare(effect)
    const saved = store(createRun(task, "task", [], owner))
    const key = `${owner.runId}:0`
    await expect(activate(task, saved)).resolves.toMatchObject({
      status: "suspended",
      key,
    })
    expect(saved.records).toHaveLength(1)
    answer = false
    await expect(activate(prepare(effect), saved)).resolves.toMatchObject({
      value: false,
    })
    expect(calls).toEqual([key, key])
  }
)

const journalCap = 8 * 1024 * 1024
const byteLength = (text: string) => new TextEncoder().encode(text).length

it("bounds physical journal bytes before parsing and ignores admitted whitespace", async () => {
  let calls = 0
  const task = prepare(() => ++calls)
  const saved = store(createRun(task, "task", [], owner))
  await expect(
    activate(task, saved, { journal: "x".repeat(journalCap + 1) })
  ).rejects.toMatchObject({ code: "JOURNAL_LIMIT" })
  await expect(
    activate(task, saved, { journal: "é".repeat(journalCap / 2 + 1) })
  ).rejects.toMatchObject({ code: "JOURNAL_LIMIT" })
  expect(calls).toBe(0)
  await expect(
    activate(task, saved, { journal: saved.text.padEnd(journalCap, " ") })
  ).resolves.toMatchObject({ status: "done", value: 1 })
})

describe("compact journal capacity", () => {
  const count = 128
  const value = "r".repeat(512)
  const args = [Array(count).fill(1), "x".repeat(64_900), value] as const
  const beforeReturn = `import { send } from "host"
    export async function task(ids, data, result) {
      for (const id of ids) { await send(data) }
      `
  const finish = "return result }"

  function fixture(padding = 0, ending = finish) {
    let calls = 0
    let response: Arg = 0
    const text = beforeReturn + ending + " ".repeat(padding)
    const task = compileAsync(text, {
      effects: {
        host: {
          send() {
            calls++
            return response
          },
        },
      },
      limits: { maxMemory: 524_288 },
    })
    const saved = store(createRun(task, "task", args, owner))
    return {
      task,
      saved,
      calls: () => calls,
      reply: (value: Arg) => {
        response = value
      },
    }
  }

  async function cut(
    subject: ReturnType<typeof fixture>,
    committedEffects: number
  ) {
    const controller = new AbortController()
    await activate(subject.task, subject.saved, {
      signal: controller.signal,
      async append(write) {
        const accepted = await subject.saved.append(write)
        if (write.expectedPosition + 1 === committedEffects) {
          controller.abort()
        }
        return accepted
      },
    })
    expect(subject.saved.records).toHaveLength(committedEffects + 1)
  }

  it("replays an indented near-capacity prefix with the same calls, fuel and exact-fit success", async () => {
    const calibration = fixture()
    expect((await activate(calibration.task, calibration.saved)).status).toBe(
      "done"
    )
    const padding = journalCap - byteLength(calibration.saved.text)

    const live = fixture(padding)
    const expected = await activate(live.task, live.saved)
    expect(expected).toMatchObject({
      status: "done",
      value,
      metrics: { committedEffects: count },
    })
    expect(byteLength(live.saved.text)).toBe(journalCap)
    expect(live.calls()).toBe(count)
    const formatted = JSON.stringify(live.saved.records, null, 2)
    expect(byteLength(formatted)).toBeGreaterThan(journalCap)
    for (const journal of [live.saved.text + "\n", formatted]) {
      await expect(
        activate(live.task, live.saved, { journal })
      ).rejects.toMatchObject({
        code: "JOURNAL_LIMIT",
      })
      expect(live.saved.records).toHaveLength(count + 2)
    }
    await expect(activate(live.task, live.saved)).resolves.toStrictEqual(
      expected
    )
    expect(live.calls()).toBe(count)

    const closing = fixture(padding)
    await cut(closing, count)
    const formattedPrefix = JSON.stringify(closing.saved.records, null, 2)
    expect(byteLength(formattedPrefix)).toBeGreaterThan(journalCap)
    await expect(
      activate(closing.task, closing.saved, { journal: formattedPrefix })
    ).rejects.toMatchObject({
      code: "JOURNAL_LIMIT",
    })
    expect(closing.saved.records).toHaveLength(count + 1)
    await expect(activate(closing.task, closing.saved)).resolves.toStrictEqual(
      expected
    )
    expect(closing.saved.text).toBe(live.saved.text)

    const resumed = fixture(padding)
    await cut(resumed, count / 2)
    const pretty = JSON.stringify(resumed.saved.records, null, 2)
    expect(byteLength(pretty)).toBeGreaterThan(byteLength(resumed.saved.text))
    for (const journal of [resumed.saved.text, pretty]) {
      const prefix = store(journal)
      const before = resumed.calls()
      expect(await activate(resumed.task, prefix, { journal })).toStrictEqual(
        expected
      )
      expect(resumed.calls() - before).toBe(count / 2)
      expect(prefix.text).toBe(live.saved.text)
    }
  })

  it("commits bounded failures for a one-byte overflow, a large result, an oversized reply and a known oversized request", async () => {
    const calibration = fixture()
    expect((await activate(calibration.task, calibration.saved)).status).toBe(
      "done"
    )
    const padding = journalCap - byteLength(calibration.saved.text)
    for (const [extra, ending, replies, dispatched] of [
      [1, finish, count, count],
      [0, "return result + result }", count, count],
      [0, finish, count - 1, count],
      [0, "await send(data); return result }", count, count],
    ] as const) {
      const subject = fixture(
        padding + extra + finish.length - ending.length,
        ending
      )
      if (replies < count) {
        await cut(subject, replies)
        subject.reply("x".repeat(8_000))
      }
      const result = await activate(subject.task, subject.saved)
      expect(result).toMatchObject({
        status: "failed",
        terminal: true,
        error: { code: "JOURNAL_LIMIT" },
        metrics: { committedEffects: replies },
      })
      expect(subject.saved.records).toHaveLength(replies + 2)
      expect(byteLength(subject.saved.text)).toBeLessThanOrEqual(journalCap)
      const { cause: _cause, ...portable } = result as Extract<
        typeof result,
        { status: "failed" }
      >
      expect(await activate(subject.task, subject.saved)).toStrictEqual(
        portable
      )
      expect(subject.calls()).toBe(dispatched)
    }
  })
})

it("keeps retained host objects by value across a later live read after replay", async () => {
  const text = `
    import { put, get, seen } from "host"
    export async function task(input) {
      await put(input)
      const read = await get()
      if (read === input) { await seen() }
      return read === input
    }
  `
  let retained: Arg
  const trace: string[] = []
  function compileStore() {
    return compileAsync(text, {
      effects: {
        host: {
          put(_ctx, row) {
            trace.push("put")
            retained = row
            return row
          },
          get() {
            trace.push("get")
            return retained
          },
          seen() {
            trace.push("seen")
          },
        },
      },
    })
  }
  const input = [{ id: 1, samples: [1] }]
  const first = compileStore()
  const initial = createRun(first, "task", input, owner)
  const live = await activate(first, store(initial))
  const saved = store(initial)
  const controller = new AbortController()
  trace.length = 0
  await activate(first, saved, {
    signal: controller.signal,
    append: async (write) => {
      const committed = await saved.append(write)
      controller.abort()
      return committed
    },
  })
  await expect(activate(compileStore(), saved)).resolves.toStrictEqual(live)
  expect(trace).toEqual(["put", "get"])
  expect(live).toMatchObject({ status: "done", value: false })
  if (live.status !== "done") {
    throw new Error("Expected the durable guest to finish.")
  }
  trace.length = 0
  expect(await compileStore().callWithMetrics("task", input)).toStrictEqual({
    value: live.value,
    metrics: live.metrics,
  })
  expect(trace).toEqual(["put", "get"])
})

it("refuses reply identity and malformed argument data without a live call", async () => {
  let calls = 0
  const task = prepare(() => ++calls)
  const saved = store(createRun(task, "task", [0], owner))
  await activate(task, saved)
  const [header, reply, terminal] = saved.records as [
    unknown,
    unknown[],
    unknown,
  ]
  for (const [journal, code] of [
    [
      [header, ["effect", "host", "different", ...reply.slice(3)]],
      "JOURNAL_IMPORT",
    ],
    [[header, [...reply.slice(0, 4), [2], reply[5]]], "JOURNAL_ARGUMENTS"],
    [[header, reply, terminal, reply], "JOURNAL_INVALID"],
    [[header, [...reply.slice(0, 5), ["r", 0]]], "JOURNAL_INVALID"],
  ] as const) {
    await expect(
      activate(task, saved, { journal: JSON.stringify(journal) })
    ).rejects.toMatchObject({ code })
    expect(calls).toBe(1)
  }
})

describe("journal structure is checked before effect dispatch", () => {
  async function fixture() {
    let calls = 0
    const task = prepare(
      () => ++calls,
      `
      import { effect } from "host"
      export async function task() {
        await effect()
        return await effect()
      }
    `
    )
    const saved = store(createRun(task, "task", [], owner))
    await expect(activate(task, saved)).resolves.toMatchObject({
      status: "done",
      value: 2,
    })
    async function refuse(journal: string, code: string, message?: string) {
      await expect(activate(task, saved, { journal })).rejects.toMatchObject({
        code,
        ...(message === undefined ? {} : { message }),
      })
      expect(calls).toBe(2)
    }
    const records = saved.records as unknown[][]
    return { records, refuse }
  }

  it("refuses objects, reserved and duplicate record keys, and excessive nesting", async () => {
    const {
      records: [manifest, reply],
      refuse,
    } = await fixture()
    const text = JSON.stringify([
      manifest,
      [...reply!.slice(0, 5), "invalid-wire-value"],
    ])
    const nested = Array.from({ length: 50 }).reduce<string>(
      (value) => `["a",${value}]`,
      "0"
    )
    for (const [value, message] of [
      ['{"__proto__":{"polluted":true}}'],
      ['{"key":1,"key":2}'],
      ['["o",["__proto__",1]]'],
      ['["o",["key",1],["key",2]]'],
      [nested, "Journal value is nested too deeply."],
    ] as const) {
      await refuse(
        text.replace('"invalid-wire-value"', value),
        "JOURNAL_INVALID",
        message
      )
    }
    expect(Object.hasOwn(Object.prototype, "polluted")).toBe(false)
  })

  it("refuses a raw journal object without reading its properties", async () => {
    const { refuse } = await fixture()
    let reads = 0
    const raw = {
      get length() {
        reads++
        return 0
      },
    }
    await refuse(raw as unknown as string, "JOURNAL_INVALID")
    expect(reads).toBe(0)
  })

  it("checks manifest argument depth before measuring the canonical journal", async () => {
    const { records, refuse } = await fixture()
    let value: unknown = 0
    for (let depth = 0; depth < 50; depth++) {
      value = ["a", value]
    }
    const manifest = [...records[0]!]
    manifest[4] = [value]
    const journal = JSON.stringify([manifest])
    const stringify = vi.spyOn(JSON, "stringify")
    let measuredManifest: boolean
    try {
      await refuse(journal, "JOURNAL_INPUT")
      measuredManifest = stringify.mock.calls.some(
        ([value]) =>
          Array.isArray(value) &&
          value.length === manifest.length &&
          value[8] === manifest[8] &&
          value[9] === manifest[9]
      )
    } finally {
      stringify.mockRestore()
    }
    expect(measuredManifest).toBe(false)
  })

  it("refuses wrong types in every manifest and journal record position", async () => {
    const { records, refuse } = await fixture()
    const [manifest, reply, secondReply, done] = records
    const failed = ["failed", "TYPE_ERROR", "Failure.", 1, 1, [1, 1, 2]]
    const types = [
      {
        prefix: [],
        record: manifest!,
        code: [
          "JOURNAL_FORMAT",
          "JOURNAL_ENGINE",
          "JOURNAL_SOURCE",
          "JOURNAL_EXPORT",
          "JOURNAL_INPUT",
          "JOURNAL_EFFECTS",
          "JOURNAL_SETTINGS",
          "JOURNAL_LIMITS",
          "JOURNAL_RUN",
          "JOURNAL_SCOPE",
        ],
      },
      { prefix: [manifest], record: reply!, code: [] },
      { prefix: [manifest, reply, secondReply], record: done!, code: [] },
      { prefix: [manifest, reply, secondReply], record: failed, code: [] },
    ]
    for (const { prefix, record, code } of types) {
      for (let index = 0; index < record.length; index++) {
        const malformed = [...record]
        malformed[index] = {}
        await refuse(
          JSON.stringify([...prefix, malformed]),
          code[index] ?? "JOURNAL_INVALID"
        )
      }
    }

    for (const terminal of [done!, failed]) {
      for (let index = 0; index < 3; index++) {
        const metrics = [...(terminal.at(-1) as unknown[])]
        metrics[index] = "invalid"
        await refuse(
          JSON.stringify([
            manifest,
            reply,
            secondReply,
            [...terminal.slice(0, -1), metrics],
          ]),
          "JOURNAL_INVALID"
        )
      }
    }
  })
})

it("keeps a terminal acknowledgement that won before abort", async () => {
  const task = compileAsync("export async function task() { return 7 }")
  const saved = store(createRun(task, "task", [], owner))
  const controller = new AbortController()
  const ack = Promise.withResolvers<boolean>()
  const started = Promise.withResolvers<void>()
  const activation = activate(task, saved, {
    signal: controller.signal,
    append: () => {
      started.resolve()
      return ack.promise
    },
  })
  await started.promise
  ack.resolve(true)
  queueMicrotask(() => controller.abort())
  await expect(activation).resolves.toMatchObject({ status: "done", value: 7 })
})

describe("closing a continuation paused inside for...of", () => {
  const text = `
    import { effect } from "host"
    export async function task() {
      for (const n of [1, 2, 3]) { await effect(n) }
      await effect(99)
      return 100
    }
  `

  function pausedFuel() {
    const limits = resolveLimits(undefined)
    const { bound, exports } = bindTask(
      text,
      limits,
      false,
      new Map([["host", new Set(["effect"])]])
    )
    const budget = createBudget(limits)
    const continuation = startTask(
      text,
      bound,
      [],
      exports.get("task")!,
      [],
      () => {
        throw new Error("Unexpected inline host call.")
      },
      budget
    )
    expect(continuation.next()).toMatchObject({
      done: false,
      value: { args: [1] },
    })
    const fuel = budget.fuelUsed
    const memoryLeft = budget.memoryLeft
    expect(continuation.return(undefined)).toStrictEqual({
      done: true,
      value: undefined,
    })
    expect(budget.fuelUsed).toBe(fuel)
    expect(budget.memoryLeft).toBe(memoryLeft + 1)
    return fuel
  }

  it.each(["suspend", "abort", "append fails"] as const)(
    "reports %s and performs no more guest work after the first await",
    async (stop) => {
      const controller = new AbortController()
      const reason = new Error(stop)
      const seen: Arg[] = []
      const task = prepare((context, n) => {
        seen.push(n)
        if (stop === "suspend") {
          return durableContext(context).pending
        }
        if (stop === "abort") {
          controller.abort(reason)
        }
        return n
      }, text)
      const saved = store(createRun(task, "task", [], owner))
      let appends = 0
      const result = await activate(task, saved, {
        signal: controller.signal,
        async append() {
          appends++
          throw reason
        },
      })
      expect(result.metrics).toMatchObject({
        fuelUsed: pausedFuel() + 1, // The boundary charges one unit for preparing the first call.
        committedEffects: 0,
      })
      expect(seen).toStrictEqual([1])
      expect(appends).toBe(stop === "append fails" ? 1 : 0)
      expect(saved.records).toHaveLength(1)
      if (stop === "suspend") {
        expect(result).toMatchObject({
          status: "suspended",
          key: `${owner.runId}:0`,
        })
      } else {
        expect(result).toMatchObject({
          status: "failed",
          terminal: false,
          error: { code: stop === "abort" ? "TASK_ABORTED" : "TASK_STORAGE" },
        })
        expect(result.status === "failed" && result.cause).toBe(reason)
      }
    }
  )
})

it.each([
  ['{ b: 1, "2": 2, "1": 3 }', { b: 1, "2": 2, "1": 3 }, ["1", "2", "b"]],
  ['{ "10": 1, "9": 2, a: 3 }', { "10": 1, "9": 2, a: 3 }, ["9", "10", "a"]],
] as const)(
  "round-trips the guest key order for %s in effect arguments, replies and results",
  async (literal, record, keys) => {
    const seen: Arg[] = []
    const text = `
    import { effect } from "host"
    export async function task() {
      const value = await effect(${literal})
      await effect(Object.keys(value))
      return value
    }
  `
    const effect: Effect = (_ctx, arg) => {
      seen.push(arg)
      return record
    }
    const task = prepare(effect, text)
    const saved = store(createRun(task, "task", [], owner))
    const controller = new AbortController()
    await activate(task, saved, {
      signal: controller.signal,
      async append(write) {
        const accepted = await saved.append(write)
        controller.abort()
        return accepted
      },
    })
    const encoded = [
      "o",
      ...keys.map((key) => [key, record[key as keyof typeof record]]),
    ]
    const restored = store(saved.text)
    const first = restored.records[1] as unknown[]
    expect(first.slice(4)).toStrictEqual([[encoded], encoded])
    const replay = await activate(prepare(effect, text), restored)
    expect(replay).toMatchObject({ status: "done", value: record })
    expect(seen).toHaveLength(2)
    expect(Object.keys(seen[0]!)).toEqual(keys)
    expect(seen[1]).toEqual(keys)
    const terminal = restored.records.at(-1) as unknown[]
    expect(terminal.slice(0, 2)).toStrictEqual(["done", encoded])
    const duplicate = await activate(task, store(restored.text))
    expect(duplicate).toStrictEqual(replay)
    expect(
      duplicate.status === "done" && Object.keys(duplicate.value!)
    ).toEqual(keys)
    expect(seen).toHaveLength(2)
    if (replay.status !== "done") {
      throw new Error("Expected the durable guest to finish.")
    }
    const replayTrace = seen.splice(0)
    expect(await task.callWithMetrics("task")).toStrictEqual({
      value: replay.value,
      metrics: replay.metrics,
    })
    expect(seen).toStrictEqual(replayTrace)
  }
)
