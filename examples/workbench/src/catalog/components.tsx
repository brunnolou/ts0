import type { ReactNode } from "react"
import type { CatalogRegistry } from "@ts0/react"
import type { catalog } from "./workbench-catalog"
import type { Region, Severity, Status, Tier } from "../state/incidents"

type Children = { children?: ReactNode }

function Panel({
  label,
  variant,
  children,
}: Children & { label: string; variant: string }) {
  return (
    <section
      aria-label={label}
      className={`guest-panel guest-panel--${variant}`}
    >
      {children}
    </section>
  )
}

function Heading({ title, detail }: { title: string; detail?: string }) {
  return (
    <header className="guest-heading">
      <h2>{title}</h2>
      {detail && <p>{detail}</p>}
    </header>
  )
}

function Text({ tone, children }: Children & { tone?: string }) {
  return (
    <span className={`guest-text guest-text--${tone ?? "strong"}`}>
      {children}
    </span>
  )
}

function Stack({ flow, children }: Children & { flow: string }) {
  return <div className={`stack stack--${flow}`}>{children}</div>
}

function MetricGrid({ children }: Children) {
  return <div className="metric-grid">{children}</div>
}

function Sparkline({
  values,
  label,
}: {
  values: readonly number[]
  label: string
}) {
  const max = Math.max(1, ...values)
  const points = values
    .map(
      (value, i) =>
        `${(i * 200) / Math.max(1, values.length - 1)},${49 - (Math.max(0, value) / max) * 40}`
    )
    .join(" ")
  return (
    <figure className="sparkline">
      <figcaption>{label}</figcaption>
      <svg viewBox="0 0 200 52" preserveAspectRatio="none" aria-hidden="true">
        <path className="sparkline-grid" d="M0 10H200 M0 30H200 M0 50H200" />
        <polyline points={points} vectorEffect="non-scaling-stroke" />
      </svg>
    </figure>
  )
}

function MetricCard({
  label,
  value,
  detail,
  tone,
  trend,
}: {
  label: string
  value: string
  detail: string
  tone: string
  trend?: readonly number[]
}) {
  return (
    <div className={`metric metric--${tone}`}>
      <span className="metric-label">{label}</span>
      <strong>{value}</strong>
      <span className="metric-detail">{detail}</span>
      {trend && <Sparkline values={trend} label={`${label} trend`} />}
    </div>
  )
}

function BarMeter({
  value,
  label,
  detail,
}: {
  value: number
  label: string
  detail: string
}) {
  return (
    <div className="cohort">
      <div>
        <strong>{label}</strong>
        <span>{detail}</span>
      </div>
      <progress max={100} value={value} aria-label={`ARR share in ${label}`} />
      <span className="cohort-share">{value}%</span>
    </div>
  )
}

function StatusBadge({ status }: { status: Status }) {
  const label = {
    open: "Open",
    mitigating: "Mitigating",
    resolved: "Resolved",
  }[status]
  return <span className={`badge badge--${status}`}>{label}</span>
}

function QueueTable({ children }: Children) {
  return (
    <div className="queue-table">
      <div className="queue-fields" aria-hidden="true">
        <span>Incident / account</span>
        <span className="incident-region">Region</span>
        <span>Severity</span>
        <span className="badge">Status</span>
        <span className="incident-sla">SLA</span>
        <span>Risk</span>
      </div>
      <div className="queue-rows">{children}</div>
    </div>
  )
}

function IncidentRow({
  id,
  title,
  account,
  tier,
  region,
  severity,
  status,
  risk,
  sla,
  selected,
  pinned,
  onSelect,
}: {
  id: string
  title: string
  account: string
  tier: Tier
  region: Region
  severity: Severity
  status: Status
  risk: number
  sla: number
  selected: boolean
  pinned: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      className="incident-row"
      data-incident-id={id}
      aria-label={`${title}, ${account}, ${tier}, ${region}, ${severity}, ${status}, risk ${risk}${status === "resolved" ? "" : `, SLA ${sla} minutes`}${pinned ? ", pinned" : ""}`}
      aria-pressed={selected}
      onClick={onSelect}
    >
      <span className="incident-title">
        <strong>{title}</strong>
        <span>
          {account} · {tier}
          {pinned && " · Pinned"}
        </span>
      </span>
      <span className="incident-region">{region}</span>
      <span className={`severity severity--${severity}`}>{severity}</span>
      <StatusBadge status={status} />
      <span
        className={`incident-sla ${sla <= 30 && status !== "resolved" ? "severity--critical" : ""}`}
      >
        {status === "resolved" ? "—" : `${sla}m`}
      </span>
      <strong className="incident-risk">{risk}</strong>
    </button>
  )
}

function ActionButton({
  label,
  variant,
  disabled,
  onCommand,
}: {
  label: string
  variant: string
  disabled?: boolean
  onCommand: () => void
}) {
  return (
    <button
      type="button"
      className={`button button--${variant}`}
      onClick={onCommand}
      disabled={disabled}
    >
      {label}
    </button>
  )
}

function FilterChip({
  label,
  active,
  onCommand,
}: {
  label: string
  active: boolean
  onCommand: () => void
}) {
  return (
    <button
      type="button"
      className="filter-chip"
      aria-pressed={active}
      onClick={onCommand}
    >
      {label}
    </button>
  )
}

function Callout({
  title,
  detail,
  tone,
}: {
  title: string
  detail: string
  tone: string
}) {
  return (
    <div className={`callout callout--${tone}`}>
      <strong>{title}</strong>
      <p>{detail}</p>
    </div>
  )
}

function KeyValueList({
  rows,
}: {
  rows: readonly { label: string; value: string }[]
}) {
  return (
    <dl className="key-values">
      {rows.map(({ label, value }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function EmptyState({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      <p>{detail}</p>
    </div>
  )
}

function Link({ href, label }: { href: string; label: string }) {
  return <a href={href}>{label}</a>
}

const components = {
  Panel,
  Heading,
  Text,
  Stack,
  MetricGrid,
  MetricCard,
  Sparkline,
  BarMeter,
  QueueTable,
  IncidentRow,
  StatusBadge,
  ActionButton,
  FilterChip,
  Callout,
  KeyValueList,
  EmptyState,
  Link,
} satisfies CatalogRegistry<typeof catalog>

export { components }
