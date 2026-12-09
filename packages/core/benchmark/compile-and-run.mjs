import assert from "node:assert/strict"
import { cpus } from "node:os"
import { compile } from "../dist/index.js"

// From the repo root, run pnpm --filter @ts0/core build first.
const increments = 996
const source = [
  "export function count(): number {",
  "  let total: number = 0",
  ...Array(increments).fill("  total = total + 1"),
  "  return total",
  "}",
].join("\n")
const warmups = 100
const samples = 500
const durations = []

for (let i = -warmups; i < samples; i++) {
  const start = performance.now()
  const result = compile(source).call("count")
  const duration = performance.now() - start
  assert.equal(result, increments)
  if (i >= 0) {
    durations.push(duration)
  }
}

durations.sort((a, b) => a - b)
const middle = samples / 2
const median = (durations[middle - 1] + durations[middle]) / 2
console.log(`${cpus()[0].model}, Node ${process.versions.node}`)
console.log(
  `${source.split("\n").length} lines, ${samples} samples, ${warmups} warmups`
)
console.log(`${median.toFixed(3)} ms median to compile and run`)
