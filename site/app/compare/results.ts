import { readRepositoryFile } from "./files"

type MetricValue = {
  subject: "ts0" | "alternative"
  label: string
  value: number
  p95?: number
  samples?: number
}

const metricUnits = [
  "bytes",
  "ms",
  "us",
  "per-second",
  "count",
  "lines",
] as const

type MetricUnit = (typeof metricUnits)[number]

type Metric = {
  id: string
  label: string
  unit: MetricUnit
  better: "lower" | "higher"
  method: string
  values: MetricValue[]
}

type Probe = { id: string; label: string; ts0: string; alternative: string }

type Results = {
  slug: string
  measuredAt: string
  environment: { os: string; cpu: string; node: string; browser?: string }
  versions: Record<string, string>
  inputsSha256?: string
  metrics: Metric[]
  probes?: Probe[]
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function readable(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0
}

function id(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
}

function numeric(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
}

function strings(value: unknown): value is Record<string, string> {
  return (
    record(value) &&
    Object.keys(value).length > 0 &&
    Object.entries(value).every(
      ([key, item]) => readable(key) && readable(item)
    )
  )
}

function date(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  )
}

function validMetricValue(
  entry: unknown,
  requiresSamples: boolean
): entry is MetricValue {
  if (
    !record(entry) ||
    (entry.subject !== "ts0" && entry.subject !== "alternative") ||
    !readable(entry.label) ||
    !numeric(entry.value) ||
    (!requiresSamples && !Number.isSafeInteger(entry.value))
  ) {
    return false
  }
  if (
    !requiresSamples &&
    entry.p95 === undefined &&
    entry.samples === undefined
  ) {
    return true
  }
  return (
    numeric(entry.p95) &&
    (requiresSamples || Number.isSafeInteger(entry.p95)) &&
    entry.p95 >= entry.value &&
    numeric(entry.samples) &&
    Number.isSafeInteger(entry.samples) &&
    entry.samples > 0
  )
}

function validMetric(metric: unknown): metric is Metric {
  if (
    !record(metric) ||
    !id(metric.id) ||
    !readable(metric.label) ||
    !metricUnits.some((unit) => unit === metric.unit) ||
    (metric.better !== "lower" && metric.better !== "higher") ||
    !readable(metric.method) ||
    !Array.isArray(metric.values)
  ) {
    return false
  }
  const requiresSamples =
    metric.unit === "ms" || metric.unit === "us" || metric.unit === "per-second"
  return (
    metric.values.every((entry) => validMetricValue(entry, requiresSamples)) &&
    metric.values.some((entry) => entry.subject === "ts0") &&
    metric.values.some((entry) => entry.subject === "alternative") &&
    new Set(
      metric.values.map(({ subject, label }) =>
        JSON.stringify([subject, label])
      )
    ).size === metric.values.length
  )
}

function validProbe(probe: unknown): probe is Probe {
  return (
    record(probe) &&
    id(probe.id) &&
    readable(probe.label) &&
    readable(probe.ts0) &&
    readable(probe.alternative)
  )
}

function unique<T extends { id: string }>(entries: T[]) {
  return new Set(entries.map((entry) => entry.id)).size === entries.length
}

function loadResults(slug: string): Results {
  const path = `spikes/${slug}/results.json`
  const input: unknown = JSON.parse(readRepositoryFile(path))
  if (
    !record(input) ||
    input.slug !== slug ||
    !date(input.measuredAt) ||
    !strings(input.environment) ||
    !["os", "cpu", "node"].every((key) =>
      Object.hasOwn(input.environment as object, key)
    ) ||
    !strings(input.versions) ||
    (input.inputsSha256 !== undefined &&
      (typeof input.inputsSha256 !== "string" ||
        !/^[a-f0-9]{64}$/.test(input.inputsSha256))) ||
    !Array.isArray(input.metrics) ||
    input.metrics.length === 0 ||
    !input.metrics.every(validMetric) ||
    !unique(input.metrics) ||
    (input.probes !== undefined &&
      (!Array.isArray(input.probes) ||
        !input.probes.every(validProbe) ||
        !unique(input.probes)))
  ) {
    throw new Error(`Invalid comparison measurements in ${path}`)
  }
  return input as Results
}

function findMetric(results: Results, id: string): Metric {
  const metric = results.metrics.find((metric) => metric.id === id)
  if (!metric) {
    throw new Error(
      `Missing metric "${id}" in spikes/${results.slug}/results.json`
    )
  }
  return metric
}

export { findMetric, loadResults }
export type { Metric, MetricValue, Results }
