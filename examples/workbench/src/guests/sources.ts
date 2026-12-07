const slots = ["kpis", "queue", "breakdown", "inspector"] as const
type Slot = (typeof slots)[number]

const slotLabels: Record<Slot, string> = {
  kpis: "Overview",
  queue: "Incident queue",
  breakdown: "Regional exposure",
  inspector: "Incident detail",
}

const rankSource = `
interface Candidate {
  id: string
  title: string
  account: string
  tier: "enterprise" | "growth" | "starter"
  region: "us-east" | "eu-west" | "ap-south"
  status: "open" | "mitigating" | "resolved"
  arr: number
  slaRemainingMin: number
  errorRate: number
  tags: readonly string[]
  pinned: boolean
}

interface ScoreInput {
  incidents: readonly Candidate[]
  filters: { region: string; tier: string; status: string; search: string; minRiskScore: number }
  weights: { arrWeight: number; slaWeight: number; errorWeight: number }
}

// Score eligible incidents from 0 to 100. Pinning takes precedence in the queue.
export function rank(data: ScoreInput) {
  const { filters, weights, incidents } = data
  const total = Math.max(1, weights.arrWeight + weights.slaWeight + weights.errorWeight)
  const search = filters.search.trim().toLowerCase()
  const matching = incidents.filter((incident) => {
    return (filters.region === "all" || incident.region === filters.region)
      && (filters.tier === "all" || incident.tier === filters.tier)
      && (filters.status === "all" || incident.status === filters.status)
      && (incident.id + " " + incident.title + " " + incident.account + " " + incident.tags.join(" ")).toLowerCase().includes(search)
  })
  return matching.map((incident) => {
    const exposure = Math.min(100, incident.arr / 20000)
    const urgency = Math.max(0, 100 - incident.slaRemainingMin)
    const degradation = Math.min(100, incident.errorRate * 5)
    let risk: number = Math.round((exposure * weights.arrWeight + urgency * weights.slaWeight + degradation * weights.errorWeight) / total)
    if (incident.status === "resolved") {
      risk = 0
    }
    return { id: incident.id, risk, pinned: incident.pinned }
  }).filter((row) => row.risk >= filters.minRiskScore)
    .toSorted((left, right) => Number(right.pinned) - Number(left.pinned) || right.risk - left.risk)
}
`.trim()

const widgetSources: Record<Slot, string> = {
  kpis: `
import { readSlaWindow } from "@host/telemetry"

export function View(data) {
  const slaWindow = readSlaWindow()
  const active = data.rows.filter((row) => row.status !== "resolved")
  const critical = active.filter((row) => row.severity === "critical")
  const near = active.filter((row) => row.slaRemainingMin <= slaWindow)
  const revenue = active.reduce((sum, row) => sum + row.arr, 0)
  const mean = active.length === 0 ? 0 : active.reduce((sum, row) => sum + row.latencyMs, 0) / active.length
  return <Panel label="Incident overview" variant="overview">
    <MetricGrid>
      <MetricCard label="Active incidents" value={String(active.length)} detail={String(critical.length) + " critical"} tone="accent" />
      <MetricCard label="ARR at risk" value={"$" + String(Math.round(revenue / 10000) / 100) + "M"} detail="Active accounts in scope" tone="neutral" />
      <MetricCard label={"SLA due within " + String(slaWindow) + " min"} value={String(near.length)} detail="Across active incidents" tone="danger" />
      <MetricCard label="Mean latency" value={String(Math.round(mean)) + " ms"} detail="Across active incidents" tone="warning" />
    </MetricGrid>
  </Panel>
}
`.trim(),
  queue: `
export function View(data) {
  return <Panel label="Ranked incident queue" variant="queue">
    <Heading title="Incident queue" detail={String(data.rows.length) + " matching incidents · ranked by risk"} />
    {data.rows.length === 0
      ? <EmptyState title="No matching incidents" detail="Clear a filter or lower the risk threshold." />
      : <QueueTable>{data.rows.map((row) => <IncidentRow key={row.id}
          id={row.id} title={row.title} account={row.account} tier={row.tier}
          region={row.region} severity={row.severity} status={row.status}
          risk={row.risk} sla={Math.ceil(row.slaRemainingMin)} pinned={row.pinned}
          selected={row.id === data.selectedId}
          onSelect={{ type: "selectIncident", payload: { id: row.id } }} />)}</QueueTable>}
  </Panel>
}
`.trim(),
  breakdown: `
export function View(data) {
  const active = data.rows.filter((row) => row.status !== "resolved")
  const total = active.reduce((sum, row) => sum + row.arr, 0)
  const regions = ["us-east", "eu-west", "ap-south"]
  return <Panel label="Regional exposure" variant="cohorts">
    <Heading title="Regional exposure" detail="Share of active ARR in scope" />
    {regions.map((region) => {
      const cohort = active.filter((row) => row.region === region)
      const revenue = cohort.reduce((sum, row) => sum + row.arr, 0)
      const share = total === 0 ? 0 : Math.round(revenue * 100 / total)
      return <BarMeter key={region} label={region} value={share}
        detail={"$" + String(Math.round(revenue / 1000)) + "k · " + String(cohort.length) + " active"} />
    })}
    <Stack flow="wrap">
      {regions.map((region) => <FilterChip key={region} label={region}
        active={data.region === region} onCommand={{ type: "applyFilter", payload: { region } }} />)}
      <FilterChip label="All regions" active={data.region === "all"} onCommand={{ type: "clearFilters" }} />
    </Stack>
  </Panel>
}
`.trim(),
  inspector: `
export function View(data) {
  const row = data.rows.find((item) => item.id === data.selectedId)
  if (row === undefined) {
    return <Panel label="Incident detail" variant="detail">
      <EmptyState title="Select an incident" detail="Pick a visible queue row to inspect telemetry and respond." />
      <ActionButton label="Focus nearest critical" variant="secondary" onCommand={{ type: "focusCritical" }} />
    </Panel>
  }
  const elapsedWindow = row.history[row.history.length - 1] - row.history[0]
  const projected = Math.max(0, Math.round((row.errorRate + elapsedWindow) * 10) / 10)
  const remaining = Math.ceil(row.slaRemainingMin)
  const urgent = row.status !== "resolved" && remaining <= 30
  const nextOwner = data.owners[(data.owners.indexOf(row.owner) + 1) % data.owners.length]
  return <Panel label="Incident detail" variant="detail">
    <Stack flow="row"><Text tone="muted">{row.id}</Text><StatusBadge status={row.status} /></Stack>
    <Heading title={row.title} detail={row.account + " · " + row.region} />
    <KeyValueList rows={[
      { label: "Owner", value: row.owner },
      { label: "Account ARR", value: "$" + String(Math.round(row.arr / 1000)) + "k" },
      { label: "Affected users", value: String(row.affectedUsers) },
      { label: "Latency", value: String(row.latencyMs) + " ms" }
    ]} />
    <Sparkline values={row.history} label={"Error rate · " + String(row.errorRate) + "%"} />
    <Callout title={row.status === "resolved" ? "Incident resolved" : "SLA projection"}
      detail={row.status === "resolved" ? "Live telemetry is paused for this incident."
        : String(remaining) + " min remaining · " + String(projected) + "% error rate if the recent trend continues."}
      tone={urgent ? "warning" : "neutral"} />
    <Stack flow="wrap">
      <ActionButton label="Mitigate" variant="primary" disabled={row.status !== "open"}
        onCommand={{ type: "mitigateIncident", payload: { id: row.id } }} />
      <ActionButton label="Escalate" variant="secondary" disabled={row.severity === "critical" || row.status === "resolved"}
        onCommand={{ type: "escalateIncident", payload: { id: row.id } }} />
      <ActionButton label={row.pinned ? "Unpin" : "Pin"} variant="secondary"
        onCommand={{ type: "togglePin", payload: { id: row.id } }} />
      <ActionButton label={"Assign to " + nextOwner} variant="secondary"
        onCommand={{ type: "assignOwner", payload: { id: row.id, owner: nextOwner } }} />
    </Stack>
  </Panel>
}
`.trim(),
}

export { rankSource, slotLabels, slots, widgetSources }
export type { Slot }
