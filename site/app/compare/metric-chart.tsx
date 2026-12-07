import { BrandSvgText, BrandText } from "../brand"
import {
  metricAriaValue,
  metricRatio,
  metricValue,
  ts0First,
} from "./metric-format"
import type { Metric, MetricValue } from "./results"

function MetricNote({
  value,
  unit,
}: {
  value: MetricValue
  unit: Metric["unit"]
}) {
  if (value.p95 === undefined || value.samples === undefined) {
    return null
  }
  return (
    <small className="block text-xs text-muted">
      p95 {metricValue(value.p95, unit)} · n ={" "}
      {value.samples.toLocaleString("en-US")}
    </small>
  )
}

function ratioText(metric: Metric, ts0: number, { label, value }: MetricValue) {
  const alternative = value
  if (ts0 === alternative) {
    return `Same as ${label}`
  }
  const lower = metric.better === "lower"
  if (lower ? ts0 > alternative : ts0 < alternative) {
    return `${label} leads`
  }
  if (Math.min(ts0, alternative) === 0) {
    return lower ? `Zero for ts0 vs ${label}` : `Zero for ${label}`
  }
  const ratio = metricRatio(
    lower ? alternative : ts0,
    lower ? ts0 : alternative
  )
  let difference = lower ? "lower" : "higher"
  if (lower && metric.unit === "bytes") {
    difference = "smaller"
  }
  if (lower && (metric.unit === "lines" || metric.unit === "count")) {
    difference = "fewer"
  }
  return `${ratio ?? "Slightly"} ${difference} vs ${label}`
}

function MetricChart({
  metric,
  compact = false,
}: {
  metric: Metric
  compact?: boolean
}) {
  const values = ts0First(metric.values)
  const max = Math.max(...values.map(({ value }) => value)) || 1
  const primary = values[0]

  return (
    <figure
      data-metric-chart={compact ? undefined : metric.id}
      data-key-stat-chart={compact ? metric.id : undefined}
      data-key-stat-label={compact ? primary.label : undefined}
      className={
        compact
          ? "min-w-0 border border-rule bg-face p-4 md:p-5"
          : "min-w-0 border-t border-rule py-5"
      }
    >
      <figcaption className="mb-4 flex flex-wrap justify-between gap-2">
        <h3 className="font-medium">
          <BrandText>{metric.label}</BrandText>
        </h3>
        {!compact && (
          <span className="text-xs text-muted">
            {metric.better === "lower" ? "Lower" : "Higher"} is better
          </span>
        )}
      </figcaption>
      <ul className="space-y-3">
        {values.map((entry) => (
          <li key={JSON.stringify([entry.subject, entry.label])}>
            <div className="break-words text-xs font-medium">
              <BrandText>{entry.label}</BrandText>
            </div>
            <svg
              role="img"
              aria-label={`${entry.label}, ${metricAriaValue(entry.value, metric.unit)}`}
              viewBox="0 0 300 25"
              className="block w-full"
            >
              <line x1="0.5" y1="0" x2="0.5" y2="25" className="stroke-muted" />
              <rect
                x="1"
                y="5"
                height="15"
                width={
                  entry.value === 0 ? 0 : Math.max(2, (entry.value / max) * 185)
                }
                className={
                  entry.subject === "ts0" ? "fill-brand" : "fill-muted"
                }
              />
              <text
                x="300"
                y="17"
                textAnchor="end"
                fontSize="12"
                className="fill-ink tabular-nums"
                data-metric-value=""
              >
                <BrandSvgText>
                  {metricValue(entry.value, metric.unit)}
                </BrandSvgText>
              </text>
            </svg>
            {!compact && <MetricNote value={entry} unit={metric.unit} />}
          </li>
        ))}
      </ul>
      {compact ? (
        <ul className="mt-3 space-y-1 text-xs leading-relaxed text-muted">
          {values
            .filter(({ subject }) => subject === "alternative")
            .map((entry) => (
              <li key={entry.label} data-metric-ratio="">
                <BrandText>{ratioText(metric, primary.value, entry)}</BrandText>
              </li>
            ))}
        </ul>
      ) : (
        <p className="mt-4 text-xs leading-relaxed text-muted">
          <BrandText>{metric.method}</BrandText>
        </p>
      )}
    </figure>
  )
}

export { MetricChart, MetricNote }
