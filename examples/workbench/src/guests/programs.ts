import { compile, Ts0Error, type Arg, type Data } from "@ts0/core"
import {
  compileTsxView,
  resolveDashboardSlots,
  streamTsxSections,
  type RenderErrorInfo,
} from "@ts0/react"
import { catalog } from "../catalog/workbench-catalog"
import { owners, type Incident } from "../state/incidents"
import type { WorkbenchState } from "../state/workbench-store"
import { slots, widgetSources, type Slot } from "./sources"

type RankedIncident = Incident & { risk: number }
type ViewData = {
  rows: readonly RankedIncident[]
  selectedId: string
  region: string
  owners: typeof owners
}
type SlotView = ReturnType<typeof compileSlot>
type SlotState = {
  source: string
  view: SlotView
  accepted?: { data: ViewData; tree: ReturnType<SlotView["render"]> }
}
type SlotViews = Partial<Record<Slot, SlotState>>
type HealTrace = {
  slot: Slot
  attempt: number
  status: "generating" | "rejected" | "accepted"
  error?: RenderErrorInfo
}
const executionLimits = { maxFuel: 180_000, maxMemory: 220_000 }
const viewOptions = {
  catalog,
  limits: executionLimits,
  extraImports: { "@host/telemetry": { readSlaWindow } },
}
const brokenKpis =
  'export function View() { return <MetricCard label="Active incidents" value={42} detail="Active" tone="neutral" /> }'

function readSlaWindow() {
  return 30
}

function compileRank(source: string) {
  const program = compile(source, { limits: executionLimits })
  if (!program.exports.includes("rank")) {
    throw new Ts0Error("MISSING_EXPORT", 'Export a "rank" function.')
  }
  return {
    imports: program.imports,
    rank: (input: Data) => {
      const { value, metrics } = program.callWithMetrics("rank", [input])
      return { scores: decodeScores(value), metrics }
    },
  }
}

function rankIncidents(
  program: ReturnType<typeof compileRank>,
  state: Pick<
    WorkbenchState,
    "incidents" | "filters" | "weights" | "selectedId"
  >
) {
  const candidates = state.incidents.map(
    ({
      id,
      title,
      account,
      tier,
      region,
      status,
      arr,
      slaRemainingMin,
      errorRate,
      tags,
      pinned,
    }) => ({
      id,
      title,
      account,
      tier,
      region,
      status,
      arr,
      slaRemainingMin,
      errorRate,
      tags,
      pinned,
    })
  )
  const { scores, metrics } = program.rank({
    incidents: candidates,
    filters: state.filters,
    weights: state.weights,
  })
  const incidents = new Map(
    state.incidents.map((incident) => [incident.id, incident])
  )
  const rows = scores.map(({ id, risk }): RankedIncident => {
    const incident = incidents.get(id)
    if (!incident) {
      throw new Error("The score program returned an unknown incident ID.")
    }
    return { ...incident, risk: Math.round(risk) }
  })
  const data: ViewData = {
    rows,
    selectedId: state.selectedId,
    region: state.filters.region,
    owners,
  }
  return { data, metrics }
}

function decodeScores(output: Arg) {
  if (!Array.isArray(output)) {
    throw new Error(
      "The score program must return an array of incident IDs and scores."
    )
  }
  const ids = new Set<string>()
  return output.map((value: Data) => {
    if (
      typeof value !== "object" ||
      value === null ||
      Array.isArray(value) ||
      !("id" in value) ||
      typeof value.id !== "string" ||
      !("risk" in value) ||
      typeof value.risk !== "number" ||
      !Number.isFinite(value.risk) ||
      value.risk < 0 ||
      value.risk > 100 ||
      ids.has(value.id)
    ) {
      throw new Error(
        "Each score needs a unique incident ID and a risk value of 0–100."
      )
    }
    ids.add(value.id)
    return { id: value.id, risk: value.risk }
  })
}

function compileSlot(source: string) {
  const view = compileTsxView(source, viewOptions)
  if (view.initialState !== undefined) {
    throw new Error("Workbench slots require stateless views.")
  }
  return view
}

function compileInitialViews(): Record<Slot, SlotState> {
  return {
    kpis: { source: widgetSources.kpis, view: compileSlot(widgetSources.kpis) },
    queue: {
      source: widgetSources.queue,
      view: compileSlot(widgetSources.queue),
    },
    breakdown: {
      source: widgetSources.breakdown,
      view: compileSlot(widgetSources.breakdown),
    },
    inspector: {
      source: widgetSources.inspector,
      view: compileSlot(widgetSources.inspector),
    },
  }
}

function isSlot(id: string): id is Slot {
  return slots.some((slot) => slot === id)
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted || ms === 0) {
      resolve()
      return
    }
    function finish() {
      signal?.removeEventListener("abort", finish)
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(finish, ms)
    signal?.addEventListener("abort", finish, { once: true })
  })
}

async function* fencedChunks(
  sources: Record<Slot, string>,
  delay: number,
  signal?: AbortSignal
): AsyncGenerator<string> {
  for (const id of slots) {
    const prefix = "```tsx " + id + "\n"
    yield prefix.slice(0, 6)
    yield prefix.slice(6)
    await wait(delay, signal)
    if (signal?.aborted) {
      return
    }
    yield sources[id] + "\n```\n"
  }
}

function streamWidgets(
  sources: Record<Slot, string>,
  data: ViewData,
  delay: number,
  signal?: AbortSignal
) {
  let finishReplay!: (signal: AbortSignal) => void
  const replayFinished = new Promise<AbortSignal>((resolve) => {
    finishReplay = resolve
  })
  let slaWindow: number | undefined
  let pending: Promise<void> | undefined

  async function* replay(producerSignal: AbortSignal) {
    try {
      yield* fencedChunks(sources, delay, producerSignal)
    } finally {
      finishReplay(producerSignal)
    }
  }

  function readDelayedSlaWindow() {
    if (slaWindow !== undefined) {
      return slaWindow
    }
    // Keep the placeholder visible for a moment after the other slots arrive.
    pending ??= replayFinished
      .then((producerSignal) => wait(1_000, producerSignal))
      .then(() => {
        slaWindow = readSlaWindow()
      })
    throw pending
  }
  return streamTsxSections(replay, {
    ...viewOptions,
    extraImports: {
      "@host/telemetry": { readSlaWindow: readDelayedSlaWindow },
    },
    slots,
    data,
    signal,
  })
}

function healWidgets(
  sources: Record<Slot, string>,
  data: ViewData,
  options: {
    onTrace: (trace: HealTrace) => void
    onWidget?: (slot: Slot, state: SlotState) => void
    delay?: number
    signal?: AbortSignal
  }
) {
  const { onTrace, onWidget, delay = 0, signal } = options
  return resolveDashboardSlots({
    ...viewOptions,
    slots,
    data,
    maxAttempts: 2,
    signal,
    async generate({ id, attempt, feedback }) {
      if (!isSlot(id) || signal?.aborted) {
        throw new Error("Widget generation cancelled.")
      }
      onTrace({ slot: id, attempt, status: "generating" })
      await wait(delay * (slots.indexOf(id) + 1), signal)
      if (signal?.aborted) {
        throw new Error("Widget generation cancelled.")
      }
      if (id === "kpis") {
        if (attempt === 1) {
          return brokenKpis
        }
        // Replace the malformed candidate only when feedback identifies its rejected value.
        if (
          feedback?.code !== "INVALID_PROP" ||
          !feedback.message.includes('"value"')
        ) {
          return brokenKpis
        }
      }
      return sources[id]
    },
    onEvent(event) {
      if (event.type === "layout" || !isSlot(event.id) || signal?.aborted) {
        return
      }
      if (event.type === "widget") {
        onTrace({ slot: event.id, attempt: event.attempt, status: "accepted" })
        onWidget?.(event.id, {
          source: sources[event.id],
          view: event.view,
          accepted: { data, tree: event.tree },
        })
      } else {
        onTrace({
          slot: event.id,
          attempt: event.attempt,
          status: "rejected",
          error: event.error,
        })
      }
    },
  })
}

export {
  compileInitialViews,
  compileRank,
  compileSlot,
  executionLimits,
  fencedChunks,
  healWidgets,
  isSlot,
  rankIncidents,
  streamWidgets,
  viewOptions,
}
export type { HealTrace, SlotState, SlotViews, ViewData }
