import { describe, expect, it, vi } from "vitest"
import { createTs0Tools } from "../src/index.js"
import { createTs0AsyncTools } from "../src/async.js"

const execution = { toolCallId: "test", messages: [], context: {} }

describe("run_ts", () => {
  it("uses fixed host grants, guest modules, and named exports", async () => {
    const imports = { host: { rate: () => 2 } }
    const { tools, instructions } = createTs0Tools({
      imports,
      modules: { "lib:identity": "export const id = (n) => n" },
      promptIntro: "Use cents.",
    })
    imports.host.rate = () => 3
    expect(instructions).toContain('Available host imports:\n- "host": rate')
    expect(instructions).toContain("Use cents.")
    expect(
      await tools.run_ts.execute(
        {
          source:
            'import { rate } from "host"; import { id } from "lib:identity"; export const total = (n) => id(n) * rate(); export const zero = () => 0',
          exportName: "total",
          args: [21],
        },
        execution
      )
    ).toMatchObject({
      ok: true,
      value: 42,
      budget: { fuelUsed: expect.any(Number) },
    })
  })

  it("distinguishes undefined from null and handles omitted export names", async () => {
    const { run_ts } = createTs0Tools().tools
    expect(
      await run_ts.execute({ source: "export function run() {}" }, execution)
    ).toMatchObject({ ok: true, undefined: true })
    expect(
      await run_ts.execute(
        { source: "export const run = () => null" },
        execution
      )
    ).toMatchObject({ ok: true, value: null })
  })

  it("enforces runtime and UTF-8 output limits and reports source diagnostics", async () => {
    const { run_ts } = createTs0Tools({ limits: { maxFuel: 8 } }).tools
    expect(
      await run_ts.execute(
        {
          source:
            "export function run() { let n = 0; for (const x of [1, 2, 3]) { n = n + x }; return n }",
        },
        execution
      )
    ).toMatchObject({ ok: false, error: { code: "FUEL_EXCEEDED" } })
    expect(
      await run_ts.execute(
        {
          source: "export function run() {\n  return missing\n}",
        },
        execution
      )
    ).toMatchObject({
      ok: false,
      error: { code: "UNKNOWN_IDENTIFIER", line: 2, column: 10 },
    })
    expect(
      await run_ts.execute(
        {
          source:
            'import { hidden } from "host"; export const run = () => hidden()',
        },
        execution
      )
    ).toMatchObject({ ok: false, error: { code: "UNKNOWN_IMPORT" } })
    const small = createTs0Tools({ maxResultBytes: 240 }).tools.run_ts
    expect(
      await small.execute(
        {
          source: `export const run = () => "${"é".repeat(90)}"`,
        },
        execution
      )
    ).toMatchObject({ ok: false, error: { code: "RESULT_TOO_LARGE" } })
  })
})

describe("run_ts_async", () => {
  const request = {
    source:
      'import { fetchValue } from "host"; export async function run(n) { return await fetchValue(n) }',
    args: [21],
  }

  it("runs host effects and returns execution metrics", async () => {
    const fetchValue = vi.fn(async (_context, value) => ({ value }))
    const { tools, instructions } = createTs0AsyncTools({
      effects: { host: { fetchValue } },
    })
    expect(instructions).toContain('"host": fetchValue')
    expect(instructions).toContain(
      "Await each effect as its own statement, `const r = await effect(...)`"
    )
    expect(await tools.run_ts_async.execute(request, execution)).toMatchObject({
      ok: true,
      value: { value: 21 },
      budget: { committedEffects: 1 },
    })
    expect(fetchValue).toHaveBeenCalledWith(
      expect.objectContaining({ index: expect.any(Number) }),
      21
    )
  })

  it("runs an async arrow task export", async () => {
    const { run_ts_async } = createTs0AsyncTools({
      effects: { host: { fetchValue: async (_context, value) => value } },
    }).tools
    expect(
      await run_ts_async.execute(
        {
          source:
            'import { fetchValue } from "host"; export const run = async (n) => await fetchValue(n)',
          args: [21],
        },
        execution
      )
    ).toMatchObject({ ok: true, value: 21 })
  })

  it("forwards the signal and stops a pending effect", async () => {
    const controller = new AbortController()
    const fetchValue = vi.fn(({ signal }) => {
      expect(signal.aborted).toBe(false)
      return new Promise<void>(() => {})
    })
    const { run_ts_async } = createTs0AsyncTools({
      effects: { host: { fetchValue } },
    }).tools
    const pending = run_ts_async.execute(request, {
      ...execution,
      abortSignal: controller.signal,
    })
    expect(fetchValue).toHaveBeenCalledOnce()
    controller.abort()
    expect(await pending).toMatchObject({
      ok: false,
      error: { code: "TASK_ABORTED" },
    })
  })

  it("reports async compiler diagnostics and rejects unsupported modules", async () => {
    const { run_ts_async } = createTs0AsyncTools().tools
    expect(await run_ts_async.execute(request, execution)).toMatchObject({
      ok: false,
      error: { code: "UNKNOWN_IMPORT", line: 1 },
    })
    expect(() => createTs0AsyncTools({ modules: { lib: "" } })).toThrow(
      /does not support guest modules/
    )
  })
})
