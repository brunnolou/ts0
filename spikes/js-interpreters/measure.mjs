import { engines, transpile } from "./engines.mjs"
import { runIsolationProbes } from "./isolation.mjs"
import { runProbes } from "./probes.mjs"
import { aggregate, workloads } from "./workloads.mjs"

const warmup = 10
const samples = 50

function measure(
  prepare,
  iterations,
  convert = (elapsed) => elapsed / iterations
) {
  const values = []
  for (let sample = 0; sample < warmup + samples; sample += 1) {
    const operation = prepare(iterations)
    const begin = performance.now()
    for (let i = 0; i < iterations; i += 1) {
      operation(i)
    }
    if (sample >= warmup) {
      values.push(convert(performance.now() - begin))
    }
  }
  values.sort((a, b) => a - b)
  const rounded = (n) => Number(n.toFixed(4))
  const middle = Math.floor(samples / 2)
  return {
    value: rounded((values[middle - 1] + values[middle]) / 2),
    p95: rounded(values[Math.ceil(samples * 0.95) - 1]),
    samples,
  }
}

function timing(id, label, unit, method, values, better = "lower") {
  return {
    id,
    label,
    unit,
    better,
    method: `${method} Headless Chromium, ${warmup} warmup samples and ${samples} retained samples per entry.`,
    values,
  }
}

function compare(prepare, iterations, convert) {
  return engines.map(({ subject, label }, index) => ({
    subject,
    label,
    ...measure((n) => prepare(index, n), iterations, convert),
  }))
}

async function run() {
  for (const workload of workloads) {
    for (const engine of engines) {
      const actual = engine.callable(workload)(workload.input)
      if (JSON.stringify(actual) !== JSON.stringify(workload.expected)) {
        throw new Error(
          `${engine.label} / ${workload.id}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(workload.expected)}.`
        )
      }
    }
  }

  const metrics = []
  for (const workload of workloads) {
    const batch = 20
    metrics.push(
      timing(
        `transpile-${workload.id}`,
        `Convert ${workload.label} to JavaScript`,
        "ms",
        `Sucrase ${workload.jsx ? "TypeScript and classic JSX transforms" : "TypeScript transform"}, shared by both alternatives; ${batch} transforms per sample, normalized per transform.`,
        [
          {
            subject: "alternative",
            label: "Sucrase",
            ...measure(() => () => transpile(workload), batch),
          },
        ]
      ),
      timing(
        `compile-${workload.id}`,
        `Compile ${workload.label}`,
        "ms",
        `ts0 compile; Sucrase + Sval.parse; Sucrase + JS-Interpreter.appendCode (parse and register). Interpreter initialization excluded; ${batch} compiles per sample, normalized per compile.`,
        compare((index, n) => engines[index].prepare(workload, n), batch)
      )
    )
  }

  const calls = engines.map((engine) => engine.callable(aggregate))
  const prepareCall = (index) => () => calls[index](aggregate.input)
  const throughputBatch = 5
  const compareCalls = (batch, convert) => [
    ...compare(prepareCall, batch, convert),
    {
      subject: "alternative",
      label: "Sval (copied input)",
      ...measure(
        () => () => calls[1](structuredClone(aggregate.input)),
        batch,
        convert
      ),
    },
  ]
  metrics.push(
    timing(
      "call-latency",
      "Rank 1,000 records and sum the top 20",
      "ms",
      "One call per sample after program setup, including host input and output handling.",
      compareCalls(1)
    ),
    timing(
      "call-throughput",
      "Ranking calls per second",
      "count",
      `Calls per second over batches of ${throughputBatch} calls after program setup, including host input and output handling.`,
      compareCalls(
        throughputBatch,
        (elapsed) => (throughputBatch * 1_000) / elapsed
      ),
      "higher"
    )
  )

  return {
    metrics,
    probes: [...(await runProbes()), ...(await runIsolationProbes())],
  }
}

export { run }
