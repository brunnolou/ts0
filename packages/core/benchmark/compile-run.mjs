import assert from "node:assert/strict"
import { cpus } from "node:os"
import { compile } from "../dist/index.js"

const warmups = 100
const samples = 300

function scoringProgram(lines, offset) {
  const ruleCount = lines / 10 - 1
  const weights = Array.from({ length: ruleCount }, (_, i) => offset + i + 1)
  const input = { value: 2, offset: 1, cap: 100 }
  const expected = weights.reduce(
    (total, weight) =>
      total + Math.max(0, input.value * weight + input.offset - input.cap),
    0
  )
  const source = [
    "type Input = { value: number; offset: number; cap: number }",
    ...weights.map(
      (weight, i) => `function rule${i}(input: Input): number {
  const weighted = input.value * ${weight}
  const adjusted = weighted + input.offset
  const cap = input.cap
  if (adjusted > cap) {
    return adjusted - cap
  }
  return 0
}`
    ),
    "export function run(input: Input): number {",
    "  const { value, offset, cap } = input",
    "  const normalized = { value, offset, cap }",
    "  let total = 0",
    ...weights.map((_, i) => `  total = total + rule${i}(normalized)`),
    "  const min = 0",
    "  const max = 100_000_000",
    "  if (total < min) { return min }",
    "  return total > max ? max : total",
    "}",
  ].join("\n")
  assert.equal(source.split("\n").length, lines)
  return { source, args: [input], expected }
}

function measure(linesPerProgram, programCount) {
  const programs = Array.from({ length: programCount }, (_, index) =>
    scoringProgram(linesPerProgram, index * (linesPerProgram / 10 - 1))
  )
  const options =
    linesPerProgram === 10_000
      ? { limits: { maxSourceLength: 262_144 } }
      : undefined
  const expected = programs.map((program) => program.expected)
  const compileAndRun = sample(
    () =>
      programs.map(({ source, args }) =>
        compile(source, options).call("run", args)
      ),
    expected
  )
  const compiled = programs.map(({ source }) => compile(source, options))
  const call = sample(
    () => programs.map(({ args }, i) => compiled[i].call("run", args)),
    expected
  )
  return {
    lines: linesPerProgram * programCount,
    programs: programCount,
    ...compileAndRun,
    callP50Ms: call.p50Ms,
    callP95Ms: call.p95Ms,
  }
}

function sample(run, expected) {
  const durations = []
  for (let i = -warmups; i < samples; i++) {
    const start = performance.now()
    const values = run()
    const duration = performance.now() - start
    assert.deepEqual(values, expected)
    if (i >= 0) {
      durations.push(duration)
    }
  }
  durations.sort((a, b) => a - b)
  const percentile = (p) => durations[Math.ceil(p * durations.length) - 1]
  return {
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
  }
}

console.log({ cpu: cpus()[0].model, node: process.version, warmups, samples })
console.table([measure(1_000, 1), measure(10_000, 1), measure(10_000, 10)])
