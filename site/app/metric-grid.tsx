import type { ReactNode } from "react"

type Metric = {
  value: ReactNode
  unit: string
  title: string
  description: ReactNode
}

function MetricGrid({ metrics }: { metrics: readonly Metric[] }) {
  return (
    <ul className="grid divide-y divide-rule sm:grid-cols-3 sm:divide-x sm:divide-y-0">
      {metrics.map(({ value, unit, title, description }) => (
        <li key={title} className="min-w-0 px-[clamp(1rem,3vw,3.8rem)] py-7">
          <p className="font-pixel flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-[clamp(2.5rem,3.8vw,3.5rem)] leading-none tracking-tight text-accent tabular-nums">
              {value}
            </span>{" "}
            <span className="text-xs leading-none text-muted sm:text-sm">
              {unit}
            </span>
          </p>
          <h3 className="mt-3 text-base font-medium tracking-tight">{title}</h3>
          <div className="mt-1.5 text-sm leading-relaxed text-muted">
            {description}
          </div>
        </li>
      ))}
    </ul>
  )
}

export { MetricGrid }
