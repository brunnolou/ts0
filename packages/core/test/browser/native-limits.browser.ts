import { expect, it } from "vitest"
import { bind } from "../../src/bind.js"
import { createBudget } from "../../src/budget.js"
import { resolveLimits } from "../../src/errors.js"
import { compile, Ts0Error } from "../../src/index.js"
import { parse } from "../../src/parse.js"
import { scan } from "../../src/scan.js"
import { makeArray, type VMValue } from "../../src/value.js"
import { runBoundFn } from "../../src/vm.js"

it.each([
  "export function run() { return run() }",
  "export function run() { return [0].map(() => run()) }",
])("hits the ts0 stack budget before the native stack for %s", (source) => {
  const program = compile(source, { limits: { maxFuel: 1_000_000 } })
  expect(() => program.call("run")).toThrow(Ts0Error)
  expect(() => program.call("run")).toThrow(
    expect.objectContaining({
      code: "STACK_OVERFLOW",
      message: "Maximum call stack height exceeded.",
    })
  )
})

it("rejects a 16,000-level expression with DEPTH_LIMIT", () => {
  const source = `export const run = () => ${"(".repeat(16_000)}1${")".repeat(16_000)}`
  expect(() => compile(source)).toThrow(Ts0Error)
  expect(() => compile(source)).toThrow(
    expect.objectContaining({ code: "DEPTH_LIMIT" })
  )
})

it("rejects an over-depth JSX child at the child expression", () => {
  const source = "export const run = (child) => <div>{child}</div>"
  const limits = resolveLimits()
  const mod = bind(
    source,
    parse(source, scan(source, limits, true), limits, true),
    new Map()
  )
  const buildBudget = createBudget(limits)
  let child: VMValue = null
  for (let i = 0; i < buildBudget.maxValueDepth; i++) {
    child = makeArray([child], buildBudget)
  }
  // Use different budgets to exercise JSX evaluation past the array creation check.
  const callBudget = Object.assign(createBudget(limits), {
    maxValueDepth: buildBudget.maxValueDepth - 1,
  })
  expect(() =>
    runBoundFn(source, mod, [], 0, [child], () => undefined, callBudget)
  ).toThrow(
    expect.objectContaining({
      code: "DEPTH_LIMIT",
      span: { line: 1, column: source.lastIndexOf("child") + 1 },
    })
  )
})

it("rejects a 2^32-character string with MEMORY_LIMIT before allocation", () => {
  const program = compile('export const run = () => "x".repeat(4294967296)', {
    limits: { maxMemory: 524_288, maxFuel: 1_000_000 },
  })
  expect(() => program.call("run")).toThrow(Ts0Error)
  expect(() => program.call("run")).toThrow(
    expect.objectContaining({ code: "MEMORY_LIMIT" })
  )
})
