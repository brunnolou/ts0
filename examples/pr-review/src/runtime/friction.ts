import { z } from "zod"

type FrictionEventKind =
  | "tool_rejected"
  | "stream_frame_error"
  | "render_error"
  | "compile_error"
  | "budget_warning"
  | "self_assessment"

type FrictionBudget = {
  readonly fuelUsed?: number
  readonly maxFuel?: number
  readonly peakMemory?: number
  readonly maxMemory?: number
}

type FrictionEvent = {
  readonly id: string
  readonly timestamp: number
  readonly kind: FrictionEventKind
  readonly toolName?: string
  readonly errorCode?: string
  readonly errorCategory?: string
  readonly message: string
  readonly line?: number | null
  readonly column?: number | null
  readonly attempt?: number
  readonly snippet?: string
  readonly prompt?: string
  readonly budget?: FrictionBudget
}

/** An event to record. The collector assigns `id` and `timestamp` when absent. */
type FrictionEventInput = Omit<FrictionEvent, "id" | "timestamp"> & {
  readonly id?: string
  readonly timestamp?: number
}

type FrictionArea =
  | "ts0-subset"
  | "catalog-props"
  | "tool-feedback"
  | "streaming"
  | "styling"
  | "other"

type SelfAssessmentEntry = {
  readonly timestamp: number
  readonly prompt: string
  readonly retriedCount: number
  readonly summary: string
  readonly frictionAreas: readonly {
    readonly area: FrictionArea
    readonly detail: string
    readonly suggestion: string
  }[]
}

type FrictionSummary = {
  readonly totalEvents: number
  readonly rejectedWrites: number
  readonly streamFrameErrors: number
  readonly byErrorCode: Readonly<Record<string, number>>
  readonly assessments: readonly SelfAssessmentEntry[]
}

type FrictionCollector = {
  subscribe(listener: () => void): () => void
  getEvents(): readonly FrictionEvent[]
  getAssessments(): readonly SelfAssessmentEntry[]
  getSummary(): FrictionSummary
  record(event: FrictionEventInput): FrictionEvent
  recordAssessment(entry: SelfAssessmentEntry): void
  clear(): void
  exportJson(): string
  exportMarkdown(): string
}

const FRICTION_AREAS = [
  "ts0-subset",
  "catalog-props",
  "tool-feedback",
  "streaming",
  "styling",
  "other",
] as const satisfies readonly FrictionArea[]

/** What the model returns after a turn. The host adds `timestamp` and `prompt`. */
const selfAssessmentSchema = z.strictObject({
  retriedCount: z.number().int().min(0).max(100),
  summary: z.string().min(1).max(600),
  frictionAreas: z
    .array(
      z.strictObject({
        area: z.enum(FRICTION_AREAS),
        detail: z.string().min(1).max(400),
        suggestion: z.string().min(1).max(400),
      })
    )
    .max(8),
})

type SelfAssessment = z.infer<typeof selfAssessmentSchema>

const SELF_ASSESSMENT_PROMPT = `You just finished a turn that wrote a ts0 view. Assess the friction you hit.

Rules:
- Ground every claim in the tool errors listed under "Observed tool errors". Do not report friction that has no matching error.
- If there are no observed errors, return an empty "frictionAreas" array.
- "retriedCount" is the number of rejected writes before the accepted one.
- "area" is one of: ${FRICTION_AREAS.join(", ")}.
- "detail" quotes the error code and what caused it. "suggestion" names one concrete change to ts0, the catalog, or the tool feedback that would have prevented it.

Return only JSON of this shape:
{"retriedCount": number, "summary": string, "frictionAreas": [{"area": string, "detail": string, "suggestion": string}]}`

function formatTraceLine(event: FrictionEvent): string {
  const where =
    event.line != null ? ` at ${event.line}:${event.column ?? 1}` : ""
  const code = event.errorCode ? ` ${event.errorCode}` : ""
  const tool = event.toolName ? ` (${event.toolName})` : ""
  const attempt = event.attempt !== undefined ? ` attempt ${event.attempt}` : ""
  return `- ${event.kind}${tool}${attempt}${code}${where}: ${event.message}`
}

/** Appends the turn's objective error trace to `SELF_ASSESSMENT_PROMPT`. */
function buildSelfAssessmentPrompt(events: readonly FrictionEvent[]): string {
  const errors = events.filter((event) => event.kind !== "self_assessment")
  const trace =
    errors.length === 0 ? "(none)" : errors.map(formatTraceLine).join("\n")
  return `${SELF_ASSESSMENT_PROMPT}\n\nObserved tool errors:\n${trace}`
}

function escapeCell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\r?\n/g, " ")
}

function summarize(
  events: readonly FrictionEvent[],
  assessments: readonly SelfAssessmentEntry[]
): FrictionSummary {
  const byErrorCode: Record<string, number> = {}
  let rejectedWrites = 0
  let streamFrameErrors = 0
  for (const event of events) {
    if (event.kind === "tool_rejected") {
      rejectedWrites += 1
    }
    if (event.kind === "stream_frame_error") {
      streamFrameErrors += 1
    }
    if (event.errorCode) {
      byErrorCode[event.errorCode] = (byErrorCode[event.errorCode] ?? 0) + 1
    }
  }
  return Object.freeze({
    totalEvents: events.length,
    rejectedWrites,
    streamFrameErrors,
    byErrorCode: Object.freeze(byErrorCode),
    assessments,
  })
}

function toMarkdown(
  summary: FrictionSummary,
  events: readonly FrictionEvent[]
): string {
  const lines = [
    "# ts0 friction report",
    "",
    `- Events: ${summary.totalEvents}`,
    `- Rejected writes: ${summary.rejectedWrites}`,
    `- Stream frame errors: ${summary.streamFrameErrors}`,
    "",
    "## Errors by code",
    "",
  ]
  const codes = Object.entries(summary.byErrorCode).sort(
    ([a, x], [b, y]) => y - x || a.localeCompare(b)
  )
  if (codes.length === 0) {
    lines.push("No error codes recorded.")
  } else {
    lines.push("| Code | Count |", "| --- | --- |")
    for (const [code, count] of codes) {
      lines.push(`| ${escapeCell(code)} | ${count} |`)
    }
  }
  lines.push("", "## Events", "")
  if (events.length === 0) {
    lines.push("No events recorded.")
  } else {
    for (const event of events) {
      lines.push(formatTraceLine(event).replace(/\r?\n/g, " "))
    }
  }
  lines.push("", "## Self-assessments", "")
  if (summary.assessments.length === 0) {
    lines.push("No self-assessments recorded.")
  }
  for (const entry of summary.assessments) {
    lines.push(
      `### ${new Date(entry.timestamp).toISOString()} (${entry.retriedCount} retries)`,
      "",
      `Prompt: ${entry.prompt.replace(/\r?\n/g, " ")}`,
      "",
      entry.summary,
      ""
    )
    if (entry.frictionAreas.length > 0) {
      lines.push("| Area | Detail | Suggestion |", "| --- | --- | --- |")
      for (const area of entry.frictionAreas) {
        lines.push(
          `| ${area.area} | ${escapeCell(area.detail)} | ${escapeCell(area.suggestion)} |`
        )
      }
      lines.push("")
    }
  }
  return `${lines.join("\n").trimEnd()}\n`
}

/** An external store (fits `useSyncExternalStore`) for friction traces. */
function createFrictionCollector(): FrictionCollector {
  const listeners = new Set<() => void>()
  let events: readonly FrictionEvent[] = Object.freeze([])
  let assessments: readonly SelfAssessmentEntry[] = Object.freeze([])
  let summary: FrictionSummary | null = null
  let nextId = 1

  function emit(): void {
    summary = null
    for (const listener of listeners) {
      listener()
    }
  }

  function record(input: FrictionEventInput): FrictionEvent {
    const event: FrictionEvent = Object.freeze({
      ...input,
      id: input.id ?? `friction-${nextId++}`,
      timestamp: input.timestamp ?? Date.now(),
      ...(input.budget ? { budget: Object.freeze({ ...input.budget }) } : {}),
    })
    events = Object.freeze([...events, event])
    emit()
    return event
  }

  function recordAssessment(entry: SelfAssessmentEntry): void {
    const frozen: SelfAssessmentEntry = Object.freeze({
      ...entry,
      frictionAreas: Object.freeze(
        entry.frictionAreas.map((area) => Object.freeze({ ...area }))
      ),
    })
    assessments = Object.freeze([...assessments, frozen])
    record({
      kind: "self_assessment",
      timestamp: entry.timestamp,
      message: entry.summary,
      prompt: entry.prompt,
    })
  }

  function getSummary(): FrictionSummary {
    summary ??= summarize(events, assessments)
    return summary
  }

  return {
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getEvents: () => events,
    getAssessments: () => assessments,
    getSummary,
    record,
    recordAssessment,
    clear() {
      if (events.length === 0 && assessments.length === 0) {
        return
      }
      events = Object.freeze([])
      assessments = Object.freeze([])
      emit()
    },
    exportJson: () =>
      JSON.stringify({ summary: getSummary(), events }, null, 2),
    exportMarkdown: () => toMarkdown(getSummary(), events),
  }
}

export {
  buildSelfAssessmentPrompt,
  createFrictionCollector,
  SELF_ASSESSMENT_PROMPT,
  selfAssessmentSchema,
}
export type {
  FrictionArea,
  FrictionBudget,
  FrictionCollector,
  FrictionEvent,
  FrictionEventInput,
  FrictionEventKind,
  FrictionSummary,
  SelfAssessment,
  SelfAssessmentEntry,
}
