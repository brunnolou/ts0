import type { CatalogCommand } from "@ts0/react"
import type { catalog } from "../catalog/workbench-catalog"
import {
  incidents as initialIncidents,
  type Incident,
  type Region,
  type Status,
  type Tier,
} from "./incidents"

type Filters = {
  region: Region | "all"
  tier: Tier | "all"
  status: Status | "all"
  search: string
  minRiskScore: number
}

type Weights = { arrWeight: number; slaWeight: number; errorWeight: number }
type Scenario = "churn" | "outage" | "forecast"
type OperatorState = {
  incidents: readonly Incident[]
  filters: Filters
  weights: Weights
  selectedId: string
  scenario: Scenario
  tick: number
}
type Inverse = (current: OperatorState) => OperatorState
type Audit = { id: number; label: string }
type WorkbenchState = OperatorState & {
  audit: readonly Audit[]
  undo: readonly { label: string; restore: Inverse }[]
  sequence: number
}

const regions = ["us-east", "eu-west", "ap-south"] as const
const tiers = ["enterprise", "growth", "starter"] as const
const statuses = ["open", "mitigating", "resolved"] as const
const severities = ["critical", "high", "medium"] as const
const defaultFilters: Filters = {
  region: "all",
  tier: "all",
  status: "all",
  search: "",
  minRiskScore: 0,
}

const scenarios: Record<
  Scenario,
  { title: string; description: string; weights: Weights; filters: Filters }
> = {
  churn: {
    title: "Enterprise Churn Triage",
    description:
      "Prioritize customer impact and revenue exposure across the incident queue.",
    weights: { arrWeight: 48, slaWeight: 30, errorWeight: 22 },
    filters: defaultFilters,
  },
  outage: {
    title: "Regional Outage War Room",
    description: "Concentrate on US East and put service degradation first.",
    weights: { arrWeight: 15, slaWeight: 22, errorWeight: 63 },
    filters: { ...defaultFilters, region: "us-east" },
  },
  forecast: {
    title: "SLA Breach Forecasting",
    description:
      "Move incidents with the shortest response windows to the top.",
    weights: { arrWeight: 15, slaWeight: 70, errorWeight: 15 },
    filters: { ...defaultFilters, minRiskScore: 35 },
  },
}

function scenarioFields(scenario: Scenario) {
  return {
    scenario,
    weights: scenarios[scenario].weights,
    filters: scenarios[scenario].filters,
    selectedId: initialIncidents[0].id,
  }
}

function createWorkbenchState(scenario: Scenario = "churn"): WorkbenchState {
  return {
    ...scenarioFields(scenario),
    incidents: initialIncidents,
    tick: 0,
    audit: [],
    undo: [],
    sequence: 0,
  }
}

type WorkbenchEvent =
  | { type: "scenario"; scenario: Scenario }
  | { type: "filters"; filters: Partial<Filters> }
  | { type: "weight"; key: keyof Weights; value: number }
  | { type: "command"; command: CatalogCommand<typeof catalog> }
  | { type: "tick" | "undo" | "reset" }

function appendAudit(
  state: WorkbenchState,
  patch: Partial<OperatorState>,
  label: string,
  restore?: Inverse
): WorkbenchState {
  const sequence = state.sequence + 1
  return {
    ...state,
    ...patch,
    sequence,
    audit: [{ id: sequence, label }, ...state.audit].slice(0, 40),
    undo: restore
      ? [{ restore, label }, ...state.undo].slice(0, 40)
      : state.undo,
  }
}

function applyFilters(
  state: WorkbenchState,
  patch: Partial<Filters>,
  label: string
): WorkbenchState {
  if (
    Object.entries(patch).every(
      ([key, value]) => state.filters[key as keyof Filters] === value
    )
  ) {
    return state
  }
  return appendAudit(
    state,
    { filters: { ...state.filters, ...patch } },
    label,
    (current) => ({ ...current, filters: state.filters })
  )
}

function replaceIncident(
  incidents: readonly Incident[],
  id: string,
  patch: Partial<Incident>
): readonly Incident[] {
  return incidents.map((incident) =>
    incident.id === id ? { ...incident, ...patch } : incident
  )
}

function applyCommand(
  state: WorkbenchState,
  command: CatalogCommand<typeof catalog>
): WorkbenchState {
  switch (command.type) {
    case "clearFilters":
      return applyFilters(state, defaultFilters, "Cleared filters")
    case "applyFilter": {
      const { region } = command.payload
      return applyFilters(state, { region }, `Filtered to ${region}`)
    }
    case "focusCritical": {
      const critical = state.incidents
        .filter(
          (item) => item.severity === "critical" && item.status !== "resolved"
        )
        .sort((a, b) => a.slaRemainingMin - b.slaRemainingMin)[0]
      return critical
        ? appendAudit(
            state,
            { selectedId: critical.id, filters: defaultFilters },
            `Focused ${critical.id}`,
            (current) => ({
              ...current,
              selectedId: state.selectedId,
              filters: state.filters,
            })
          )
        : state
    }
  }
  const { id } = command.payload
  const incident = state.incidents.find((item) => item.id === id)
  if (!incident) {
    return state
  }
  if (command.type === "selectIncident") {
    return state.selectedId === incident.id
      ? state
      : appendAudit(
          state,
          { selectedId: incident.id },
          `Selected ${incident.id}`,
          (current) => ({ ...current, selectedId: state.selectedId })
        )
  }
  const changes = {
    escalateIncident: { severity: "critical" },
    mitigateIncident: { status: "mitigating" },
    togglePin: { pinned: !incident.pinned },
    assignOwner: {
      owner:
        command.type === "assignOwner" ? command.payload.owner : incident.owner,
    },
  } satisfies Record<string, Partial<Incident>>
  if (
    incident.status === "resolved" &&
    (command.type === "mitigateIncident" || command.type === "escalateIncident")
  ) {
    return state
  }
  const patch = changes[command.type]
  const before = Object.fromEntries(
    Object.keys(patch).map((key) => [key, incident[key as keyof Incident]])
  )
  if (Object.entries(patch).every(([key, value]) => before[key] === value)) {
    return state
  }
  const labels = {
    escalateIncident: "Escalated",
    mitigateIncident: "Started mitigation for",
    togglePin: incident.pinned ? "Unpinned" : "Pinned",
    assignOwner: "Reassigned",
  }
  return appendAudit(
    state,
    { incidents: replaceIncident(state.incidents, incident.id, patch) },
    `${labels[command.type]} ${incident.id}`,
    (current) => ({
      ...current,
      incidents: replaceIncident(current.incidents, incident.id, before),
    })
  )
}

function reduceWorkbench(
  state: WorkbenchState,
  event: WorkbenchEvent
): WorkbenchState {
  switch (event.type) {
    case "command":
      return applyCommand(state, event.command)
    case "filters":
      return applyFilters(state, event.filters, "Updated queue filters")
    case "weight": {
      const before = state.weights[event.key]
      return before === event.value
        ? state
        : appendAudit(
            state,
            { weights: { ...state.weights, [event.key]: event.value } },
            "Adjusted scoring weights",
            (current) => ({
              ...current,
              weights: { ...current.weights, [event.key]: before },
            })
          )
    }
    case "scenario": {
      const { scenario, weights, filters, selectedId } = state
      return appendAudit(
        state,
        scenarioFields(event.scenario),
        scenarios[event.scenario].title,
        (current) => ({ ...current, scenario, weights, filters, selectedId })
      )
    }
    case "undo": {
      const [last, ...undo] = state.undo
      return last
        ? appendAudit(
            { ...state, undo },
            last.restore(state),
            `Undo · ${last.label}`
          )
        : state
    }
    case "reset": {
      const { scenario, weights, filters, selectedId, tick, incidents } = state
      return appendAudit(
        state,
        { ...scenarioFields(scenario), incidents: initialIncidents, tick: 0 },
        "Reset workbench",
        () => ({ scenario, weights, filters, selectedId, tick, incidents })
      )
    }
    case "tick": {
      const tick = state.tick + 1
      return {
        ...state,
        tick,
        incidents: state.incidents.map((incident, index) => {
          if (incident.status === "resolved") {
            return incident
          }
          const errorRate = Math.max(
            0,
            Math.round(
              incident.errorRate * 10 + ((tick * 5 + index * 3) % 9) - 4
            ) / 10
          )
          return {
            ...incident,
            errorRate,
            history: [...incident.history.slice(1), errorRate],
            latencyMs: Math.max(
              65,
              incident.latencyMs + (((tick + index) % 9) - 4) * 5
            ),
            slaRemainingMin: Math.max(
              0,
              Math.round((incident.slaRemainingMin - 1 / 120) * 120) / 120
            ),
          }
        }),
      }
    }
  }
}

export {
  createWorkbenchState,
  reduceWorkbench,
  regions,
  scenarios,
  severities,
  statuses,
  tiers,
}
export type { Filters, Scenario, Weights, WorkbenchState }
