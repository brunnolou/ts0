import { compile, Ts0Error } from "@ts0/core"
import { compileAsync } from "@ts0/core/async"
import { createRun, runDurable } from "@ts0/core/durable"
import { memoryJournal } from "./memory-journal.mjs"
import { measureReact } from "./react-benchmark.jsx"

const samples = 300
const warmups = 20
const small = "export const add = (a: number, b: number) => a + b"
const sourceLength = 65_536
const prefix = "export function count() {\n  let total = 0\n"
const statement = "  total = total + 1\n"
const suffix = "  return total\n}\n"
const bodyLength = sourceLength - prefix.length - suffix.length
const large =
  prefix +
  statement.repeat(Math.floor(bodyLength / statement.length)) +
  " ".repeat(bodyLength % statement.length) +
  suffix

const sum = `
  export function sum(xs: number[]) {
    let total = 0
    for (const x of xs) { total = total + x }
    return total
  }
`
const fuelStress = `
  export function sumPairs(xs: number[]) {
    let total = 0
    for (const a of xs) {
      for (const b of xs) {
        total = total + a + b + a + b + a + b + a + b + a + b
      }
    }
    return total
  }
`
const sumEffects = `
  import { next } from "host"
  export async function sum(xs: number[]) {
    let total = 0
    for (const x of xs) {
      const value = await next(x)
      total = total + value
    }
    return total
  }
`

function exhaustFuel(program, args) {
  try {
    program.call("sumPairs", args)
  } catch (error) {
    if (error instanceof Ts0Error && error.code === "FUEL_EXCEEDED") {
      return
    }
    throw error
  }
  throw new Error("The fuel workload completed without exhausting fuel")
}

function percentiles(durations) {
  durations.sort((a, b) => a - b)
  const percentile = (p) => durations[Math.ceil(p * durations.length) - 1]
  return { p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99) }
}

function measure(run, batch = 1) {
  const sample = (size) => {
    const start = performance.now()
    for (let i = 0; i < size; i++) {
      run()
    }
    return (performance.now() - start) / size
  }
  for (let i = 0; i < warmups; i++) {
    sample(batch)
  }
  const latency = percentiles(Array.from({ length: samples }, () => sample(1)))
  if (batch > 1) {
    // Keep individual timings and include an estimate for sub-clock-tick work.
    return {
      ...latency,
      batched: {
        size: batch,
        ...percentiles(Array.from({ length: samples }, () => sample(batch))),
      },
    }
  }
  return latency
}

async function measureAsync(run, check) {
  const durations = []
  for (let i = -warmups; i < samples; i++) {
    const start = performance.now()
    const result = await run()
    const duration = performance.now() - start
    check(result)
    if (i >= 0) {
      durations.push(duration)
    }
  }
  return percentiles(durations)
}

async function measureTasks() {
  const task = compileAsync(sumEffects, {
    effects: { host: { next: async (_ctx, value) => value + 1 } },
  })
  const identity = { runId: "benchmark", scope: "browser-benchmark:v1" }
  const timings = {}
  for (const effects of [20, 100, 500]) {
    const args = [Array.from({ length: effects }, (_, i) => i)]
    const expected = (effects * (effects + 1)) / 2
    const journal = createRun(task, "sum", args, identity)
    timings[`async call, ${effects} effects`] = await measureAsync(
      () => task.call("sum", args),
      (value) => {
        if (value !== expected) {
          throw new Error(`Unexpected async result: ${value}`)
        }
      }
    )
    timings[`durable live run, ${effects} effects`] = await measureAsync(
      () => {
        const { append } = memoryJournal(identity, journal)
        return runDurable(task, { ...identity, journal, append })
      },
      (outcome) => {
        if (
          outcome.status !== "done" ||
          outcome.value !== expected ||
          outcome.metrics.committedEffects !== effects
        ) {
          throw new Error(
            `Unexpected durable outcome: ${JSON.stringify(outcome)}`
          )
        }
      }
    )
  }
  return timings
}

window.runBenchmark = async () => {
  const addProgram = compile(small)
  const sumProgram = compile(sum)
  const defaultFuel = compile(fuelStress)
  const hardFuel = compile(fuelStress, { limits: { maxFuel: 1_000_000 } })
  const numbers = [Array.from({ length: 1_000 }, (_, i) => i)]
  const addArgs = [20, 22]
  return {
    samples,
    warmups,
    unit: "ms per operation",
    timings: {
      "compile small": measure(() => compile(small), 500),
      "compile 65,536 characters": measure(() => compile(large)),
      "call small": measure(() => addProgram.call("add", addArgs), 10_000),
      "call sum 1,000": measure(() => sumProgram.call("sum", numbers), 20),
      "call to default fuel limit": measure(() =>
        exhaustFuel(defaultFuel, numbers)
      ),
      "call to hard fuel limit": measure(() => exhaustFuel(hardFuel, numbers)),
      ...(await measureTasks()),
    },
    react: measureReact(percentiles),
  }
}
