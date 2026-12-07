import { runResourceProbe } from "./probes.mjs"

self.onmessage = ({ data }) => {
  const { engine, id, options, warmupSamples, retainedSamples } = data
  if (id === "deadline-control") {
    return
  }

  const elapsed = []
  let outcome
  for (let i = 0; i < warmupSamples + retainedSamples; i += 1) {
    const start = performance.now()
    const observed = runResourceProbe(engine, id, options)
    const duration = performance.now() - start
    if (outcome !== undefined && outcome !== observed) {
      throw new Error(`Inconsistent ${engine} probe result for ${id}.`)
    }
    outcome = observed
    if (i >= warmupSamples) {
      elapsed.push(duration)
    }
  }
  elapsed.sort((a, b) => a - b)
  const middle = Math.floor(elapsed.length / 2)
  self.postMessage({
    outcome,
    median: (elapsed[middle - 1] + elapsed[middle]) / 2,
    p95: elapsed[Math.ceil(elapsed.length * 0.95) - 1],
  })
}
