import { compile } from "@ts0/core"
import {
  createBrowserDriver,
  createDomScope,
  createHeadlessDriver,
  DomError,
  normalizeDomEvent,
  type Box,
  type DomDriver,
  type DomEvent,
  type DomPolicy,
  type DomTraceEntry,
  type HeadlessNode,
  type Revision,
  type SlotGrant,
  type SlotLease,
  type TurnInput,
} from "@ts0/dom"

const controllerSource = `
import { measure, focus, scrollIntoView, preventDefault, announce } from "@ts0/dom/guest"

export function step(input) {
  const box = measure("triage")
  const width = box === null ? 0 : box.width
  const density = width < 510 ? "compact" : width < 700 ? "comfortable" : "wide"
  const { event, rows, selectedId } = input
  let chosen = rows.find((row) => row.id === selectedId)
  let effect = null
  if (event !== null && event.type === "keydown" && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
    const key = event.key
    const index = rows.findIndex((row) => row.id === selectedId)
    if (key === "c") {
      effect = { type: "clearFilters", id: "" }
    } else if ((key === "j" || key === "k") && rows.length > 0) {
      const next = index === -1 ? 0 : Math.min(rows.length - 1, Math.max(0, index + (key === "j" ? 1 : -1)))
      chosen = rows[next]
      effect = { type: "selectIncident", id: chosen.id }
    } else if (chosen !== undefined) {
      if (key === "Enter") {
        effect = { type: "inspectIncident", id: chosen.id }
      } else if (key === "e") {
        effect = { type: "escalateIncident", id: chosen.id }
      }
    }
    if (effect !== null) {
      preventDefault()
      if (key !== "c") {
        focus(chosen.id)
        scrollIntoView(chosen.id)
      }
      announce(
        key === "c"
          ? "Queue filters cleared"
          : key === "e"
            ? "Escalation requested for " + chosen.id
            : key === "Enter"
              ? "Inspecting " + chosen.id
              : "Selected " + chosen.id
      )
    }
  }
  return {
    state: {
      selectedId: chosen === undefined ? "" : chosen.id,
      density, width,
      severityPct:
        chosen === undefined ? 0 : Math.min(100, Math.max(0, Math.round(chosen.risk))),
      slaPct: chosen === undefined ? 0 : Math.min(100, Math.round(chosen.slaRemainingMin * 100 / 120)),
    },
    effects: effect === null ? [] : [effect],
  }
}

export function project(state) {
  return {
    triage: {
      attrs: { "data-density": state.density },
      vars: {
        "--severity-pct": state.severityPct,
        "--sla-pct": state.slaPct,
        "--pane-cols": state.density === "compact" ? 3 : state.density === "comfortable" ? 5 : 6,
      }
    }
  }
}
`.trim()

type Density = "compact" | "comfortable" | "wide"
type TriageState = {
  selectedId: string
  density: Density
  width: number
  severityPct: number
  slaPct: number
}
const shortcuts = {
  j: "selectIncident",
  k: "selectIncident",
  Enter: "inspectIncident",
  e: "escalateIncident",
  c: "clearFilters",
} as const
const intents = Object.values(shortcuts)
const domLimits = { maxFuel: 30_000, maxMemory: 40_000 }
type TriageEffect = { type: (typeof intents)[number]; id: string }
type TriageRow = { id: string; risk: number; slaRemainingMin: number }
type TriageInput = {
  event: DomEvent | null
  rows: readonly TriageRow[]
  selectedId: string
}
type TurnSnapshot = Pick<
  Revision<TriageState, TriageEffect>,
  "state" | "effects" | "view" | "commands" | "prevented"
> & {
  trace: readonly DomTraceEntry[]
}
type RecordedTurn = {
  input: Omit<TurnInput, "onPreventDefault">
  data: TriageInput
  snapshot: TurnSnapshot
}
type ReplayRow = {
  label: string
  expected: string
  replayed: string
  matches: boolean
}

const paneGrant = { read: true, write: true } satisfies SlotGrant
const rowGrant = { focus: true, scroll: true } satisfies SlotGrant

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function validateState(value: unknown): TriageState {
  if (
    !isRecord(value) ||
    typeof value.selectedId !== "string" ||
    (value.density !== "compact" &&
      value.density !== "comfortable" &&
      value.density !== "wide") ||
    typeof value.width !== "number" ||
    !Number.isFinite(value.width) ||
    typeof value.severityPct !== "number" ||
    !Number.isFinite(value.severityPct) ||
    typeof value.slaPct !== "number" ||
    !Number.isFinite(value.slaPct)
  ) {
    throw new DomError(
      "INVALID_STATE",
      "Expected validated triage metrics and density."
    )
  }
  return {
    selectedId: value.selectedId,
    density: value.density,
    width: value.width,
    severityPct: value.severityPct,
    slaPct: value.slaPct,
  }
}

function validateEffect(value: unknown): TriageEffect {
  if (isRecord(value) && typeof value.id === "string") {
    const type = intents.find((intent) => intent === value.type)
    if (type !== undefined) {
      return { type, id: value.id }
    }
  }
  throw new DomError(
    "INVALID_EFFECT",
    "Expected a supported triage intent and incident ID."
  )
}

function createTriageScope<Node>(driver: DomDriver<Node>, pane: Node) {
  const trace: DomTraceEntry[] = []
  const bindings = new Map<string, { node: Node; lease: SlotLease }>()
  const policy: DomPolicy<TriageState, TriageEffect> = {
    slots: {
      triage: {
        attrs: { "data-density": { enum: ["compact", "comfortable", "wide"] } },
        vars: {
          "--severity-pct": { min: 0, max: 100, unit: "%", integer: true },
          "--sla-pct": { min: 0, max: 100, unit: "%", integer: true },
          "--pane-cols": { min: 3, max: 6, integer: true },
        },
      },
    },
    validateState,
    validateEffect,
    intentKind: (effect) => effect.type,
    maxEffects: 1,
    maxMeasures: 1,
    maxCommands: 3,
    onTrace(entry) {
      trace.push(entry)
    },
    onDriverError(error, phase) {
      driverError = new DomError(
        "INVALID_INPUT",
        `${phase}: ${error instanceof Error ? error.message : String(error)}`
      )
    },
  }
  let driverError: DomError | undefined
  const scope = createDomScope(driver, policy)
  scope.attach("triage", pane, paneGrant)

  function syncRows(rows: ReadonlyMap<string, Node>) {
    for (const [ref, binding] of bindings) {
      if (rows.get(ref) !== binding.node) {
        binding.lease.release()
        bindings.delete(ref)
      }
    }
    for (const [ref, node] of rows) {
      if (!bindings.has(ref)) {
        bindings.set(ref, { node, lease: scope.attach(ref, node, rowGrant) })
      }
    }
  }

  function compileController(source: string) {
    return compile(source, {
      imports: { "@ts0/dom/guest": scope.imports },
      limits: domLimits,
    })
  }

  function run(
    program: ReturnType<typeof compileController>,
    input: TurnInput,
    data: TriageInput
  ): RecordedTurn {
    trace.length = 0
    driverError = undefined
    const revision = scope.run(
      input,
      () => program.call("step", [data]),
      (state) => {
        const view = program.call("project", [state])
        if (
          isRecord(view) &&
          isRecord(view.triage) &&
          isRecord(view.triage.attrs)
        ) {
          const density = view.triage.attrs["data-density"]
          if (density !== undefined && density !== state.density) {
            throw new DomError(
              "INVALID_PATCH",
              "data-density must equal the accepted density."
            )
          }
        }
        return view
      }
    )
    scope.flush(revision)
    if (driverError) {
      throw driverError
    }
    const { kind, allowedIntents, event, allowDelegatedCancellation } = input
    const { state, effects, view, commands, prevented } = revision
    return {
      input: { kind, allowedIntents, event, allowDelegatedCancellation },
      data,
      snapshot: {
        state,
        effects,
        view,
        commands,
        prevented,
        trace: [...trace],
      },
    }
  }

  return {
    compileController,
    dispose: scope.dispose,
    observeResize: scope.observeResize,
    run,
    syncRows,
  }
}

function createBrowserTriage(
  pane: HTMLElement,
  onAnnouncement: (text: string) => void
) {
  return createTriageScope(
    createBrowserDriver({ onAnnounce: onAnnouncement }),
    pane
  )
}

function createHeadlessTriage(box: Partial<Box> = {}) {
  const driver = createHeadlessDriver({ maxHistory: 60 })
  const pane = driver.createNode(box)
  return { driver, pane, ...createTriageScope(driver, pane) }
}

function dryRunController(
  source: string,
  data: TriageInput,
  onCompiled?: (elapsed: number) => void
) {
  const runtime = createHeadlessTriage({ width: 720 })
  try {
    const started = performance.now()
    const program = runtime.compileController(source)
    const compileMs = performance.now() - started
    onCompiled?.(compileMs)
    const result = runtime.run(program, makeTurn(null), data)
    return {
      program,
      result,
      compileMs,
      executionMs: performance.now() - started - compileMs,
    }
  } finally {
    runtime.dispose()
  }
}

function makeTurn(
  event: DomEvent | null,
  kind: TurnInput["kind"] = "init",
  preventDefault?: () => void
): TurnInput {
  if (!event) {
    return { kind, allowedIntents: [] }
  }
  const key = event.key as keyof typeof shortcuts
  const allowedIntents =
    event.type === "keydown" &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !event.shiftKey &&
    Object.hasOwn(shortcuts, key)
      ? [shortcuts[key]]
      : []
  return {
    kind: "user-event",
    event,
    // The listener has already restricted events to the pane and its cards.
    allowDelegatedCancellation: true,
    allowedIntents,
    onPreventDefault: preventDefault,
  }
}

function keyboardEvent(key: string) {
  return normalizeDomEvent({ type: "keydown", key, cancelable: true })
}

function replayTriage(source: string, records: readonly RecordedTurn[]) {
  const runtime = createHeadlessTriage()
  const nodes = new Map<string, HeadlessNode>()
  const replayed: TurnSnapshot[] = []
  try {
    const program = runtime.compileController(source)
    for (const record of records) {
      const measurement = record.snapshot.trace.find(
        (event) => event.op === "measure"
      )
      if (measurement?.box) {
        runtime.driver.setMetrics(runtime.pane, measurement.box)
      }
      const rows = new Map(
        record.data.rows.map(({ id }) => {
          let node = nodes.get(id)
          if (!node) {
            node = runtime.driver.createNode()
            nodes.set(id, node)
          }
          return [id, node]
        })
      )
      runtime.syncRows(rows)
      replayed.push(runtime.run(program, record.input, record.data).snapshot)
    }
    const checks: [
      string,
      (snapshot: TurnSnapshot, turn: number) => unknown,
    ][] = [
      ["State", (value) => value.state],
      ["Validated views", (value) => value.view],
      ["Commands / cancellation", (value) => [value.commands, value.prevented]],
      ["Host intents", (value) => value.effects],
      [
        "Driver trace",
        (value, turn) =>
          value.trace.map((entry) =>
            "revisionId" in entry ? { ...entry, revisionId: turn + 1 } : entry
          ),
      ],
    ]
    return checks.map(([label, extract]): ReplayRow => {
      const expected = JSON.stringify(
        records.map(({ snapshot }, turn) => extract(snapshot, turn)),
        null,
        2
      )
      const actual = JSON.stringify(replayed.map(extract), null, 2)
      return { label, expected, replayed: actual, matches: expected === actual }
    })
  } finally {
    runtime.dispose()
  }
}

export {
  controllerSource,
  createBrowserTriage,
  createHeadlessTriage,
  dryRunController,
  keyboardEvent,
  makeTurn,
  replayTriage,
}
export type { Density, RecordedTurn, ReplayRow, TriageInput, TriageState }
