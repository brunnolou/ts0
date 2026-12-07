import type { Metric, MetricValue } from "./results"

const integer = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 })
const threeDigits = new Intl.NumberFormat("en-US", {
  maximumSignificantDigits: 3,
})
const twoDigits = new Intl.NumberFormat("en-US", {
  maximumSignificantDigits: 2,
})

const unitSuffix = {
  bytes: " B",
  ms: " ms",
  us: " µs",
  "per-second": "/s",
  count: "",
  lines: " lines",
}

const byteScales = [
  [1e15, "PB"],
  [1e12, "TB"],
  [1e9, "GB"],
  [1e6, "MB"],
] as const

function metricValue(value: number, unit: Metric["unit"]): string {
  if (unit === "ms" && value < 1) {
    return metricValue(value * 1_000, "us")
  }
  if (unit === "bytes" && value >= 10_000) {
    const [scale, suffix] = byteScales.find(([scale]) => value >= scale) ?? [
      1e3,
      "kB",
    ]
    return `${threeDigits.format(value / scale)} ${suffix}`
  }
  const format = unit === "ms" || unit === "us" ? threeDigits : integer
  return format.format(value) + unitSuffix[unit]
}

function metricAriaValue(value: number, unit: Metric["unit"]) {
  return unit === "bytes"
    ? `${integer.format(value)} B`
    : metricValue(value, unit)
}

function ts0First(values: readonly MetricValue[]) {
  return [
    ...values.filter(({ subject }) => subject === "ts0"),
    ...values.filter(({ subject }) => subject === "alternative"),
  ]
}

function metricRatio(numerator: number, denominator: number) {
  const ratio = numerator / denominator
  if (!Number.isFinite(ratio) || ratio < 1.05) {
    return null
  }
  return `${twoDigits.format(ratio)}×`
}

export { metricAriaValue, metricRatio, metricValue, ts0First }
