"use client"

import {
  CopyIcon,
  FlaskConicalIcon,
  ShieldCheckIcon,
  SparklesIcon,
  Trash2Icon,
} from "lucide-react"
import { useState, useSyncExternalStore } from "react"
import type { ReactNode } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { runEscapeTests } from "@/runtime/escape-test"
import type { EscapeProbeResult } from "@/runtime/escape-test"
import type { FrictionEvent, SelfAssessment } from "@/runtime/friction"
import type { PrViewSnapshot } from "@/runtime/view-store"
import type { HostRuntime } from "./host-runtime"
import { IngredientReference } from "./ingredient-reference"

type RuntimePanelProps = {
  readonly host: HostRuntime
  readonly snapshot: PrViewSnapshot
  /** The last chat turn, from send until the model finished, if any. */
  readonly llmTurnMs: number | null
}

const granted = [
  "pr data",
  "Summarize via reads",
  "catalog UI",
  "guest primitives",
]
const blocked = ["fetch", "window", "document", "globalThis", "process", "eval"]

function ms(value: number): string {
  return `${value.toFixed(2)} ms`
}

function count(value: number | undefined): string {
  return value === undefined ? "–" : value.toLocaleString("en-US")
}

function bytes(value: number | undefined): string {
  return value === undefined ? "–" : `${(value / 1024).toFixed(1)} KiB`
}

function Section({
  title,
  action,
  children,
}: {
  readonly title: string
  readonly action?: ReactNode
  readonly children: ReactNode
}) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}

function Metric({
  label,
  value,
}: {
  readonly label: string
  readonly value: string
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-md border bg-card px-2 py-1.5">
      <span className="text-xs leading-snug text-muted-foreground">
        {label}
      </span>
      <span className="font-mono text-xs tabular-nums [overflow-wrap:anywhere]">
        {value}
      </span>
    </div>
  )
}

function Telemetry({ host, snapshot, llmTurnMs }: RuntimePanelProps) {
  const ai = useSyncExternalStore(
    host.ai.subscribe,
    host.ai.getSnapshot,
    host.ai.getSnapshot
  )
  const { metrics } = snapshot
  const llm =
    llmTurnMs !== null
      ? `${(llmTurnMs / 1000).toFixed(1)} s`
      : metrics.llmStreamMs !== null
        ? `${(metrics.llmStreamMs / 1000).toFixed(1)} s`
        : "preset (0 ms)"
  const { boundary } = ai
  return (
    <Section title="Live telemetry">
      <div className="grid grid-cols-2 gap-1.5">
        <Metric label="ts0 compile" value={ms(metrics.compileMs)} />
        <Metric label="ts0 render" value={ms(metrics.renderMs)} />
        <Metric
          label="fuel"
          value={`${count(metrics.fuelUsed)} / ${count(metrics.maxFuel)}`}
        />
        <Metric
          label="memory"
          value={`${bytes(metrics.peakMemory)} / ${bytes(metrics.maxMemory)}`}
        />
        <Metric label="LLM stream" value={llm} />
        <Metric label="view size" value={`${metrics.loc} lines`} />
        <Metric
          label="local interactions"
          value={`${metrics.localInteractions} (0 ms network)`}
        />
        <Metric label="VM round-trips" value={String(metrics.vmRoundTrips)} />
      </div>
      <div className="flex flex-col gap-1.5 rounded-md border bg-card px-2 py-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
          <span className="text-muted-foreground">host.ai</span>
          <span className="tabular-nums">
            {boundary.creditsRemaining} / {boundary.initialCredits} cr ·{" "}
            {boundary.cacheSize} cached
          </span>
        </div>
        {ai.events.length === 0 ? (
          <p className="text-xs text-muted-foreground">No summary calls yet.</p>
        ) : (
          <ul className="flex max-h-28 flex-col gap-1 overflow-y-auto">
            {ai.events.map((event) => (
              <li
                key={`${event.timestamp}-${event.cacheKey}-${event.errorCode ?? ""}`}
                className="flex items-center gap-2 font-mono text-[11px]"
              >
                <span
                  className={
                    event.errorCode
                      ? "text-destructive"
                      : event.cached
                        ? "text-muted-foreground"
                        : "text-primary"
                  }
                >
                  {event.errorCode
                    ? event.errorCode
                    : event.cached
                      ? "cached · 0 cr"
                      : `live · ${event.creditsCharged} cr`}
                </span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">
                  {event.focus}
                </span>
                <span className="tabular-nums text-muted-foreground">
                  {event.durationMs} ms
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Section>
  )
}

function Sandbox() {
  const [results, setResults] = useState<readonly EscapeProbeResult[]>()
  return (
    <Section
      title="Capabilities & sandbox"
      action={
        <Button
          size="xs"
          variant="outline"
          onClick={() => setResults(runEscapeTests())}
        >
          <FlaskConicalIcon />
          Run escape test
        </Button>
      }
    >
      <div className="flex flex-wrap items-center gap-1">
        <span className="w-14 text-[11px] text-muted-foreground">Granted</span>
        {granted.map((name) => (
          <Badge key={name} variant="success">
            {name}
          </Badge>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <span className="w-14 text-[11px] text-muted-foreground">Blocked</span>
        {blocked.map((name) => (
          <Badge key={name} variant="destructive" className="font-mono">
            {name}
          </Badge>
        ))}
      </div>
      {results ? (
        <ul className="flex flex-col gap-1.5">
          {results.map((probe) => (
            <li
              key={probe.id}
              className="flex flex-col gap-1 rounded-md border bg-card px-2 py-1.5"
            >
              <div className="flex items-center gap-2">
                <Badge variant={probe.blocked ? "success" : "destructive"}>
                  <ShieldCheckIcon />
                  {probe.blocked ? "BLOCKED" : "ESCAPED"}
                </Badge>
                <span className="min-w-0 flex-1 truncate text-xs">
                  {probe.label}
                </span>
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  {ms(probe.durationMs)}
                </span>
              </div>
              <p className="font-mono text-[11px] break-words text-muted-foreground">
                {probe.errorCode ? (
                  <span className="text-foreground">{probe.errorCode} · </span>
                ) : null}
                {probe.message}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
    </Section>
  )
}

/** The events since the last self-assessment: the latest turn's friction. */
function latestTurn(
  events: readonly FrictionEvent[]
): readonly FrictionEvent[] {
  const last = events.findLastIndex((event) => event.kind === "self_assessment")
  return events.slice(last + 1)
}

function copy(text: string) {
  void globalThis.navigator?.clipboard?.writeText(text).catch(() => undefined)
}

async function requestAssessment(
  events: readonly FrictionEvent[]
): Promise<SelfAssessment> {
  const response = await fetch("/api/self-assessment", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      events: events
        .slice(-50)
        .map(
          ({
            prompt: _prompt,
            snippet: _snippet,
            budget: _budget,
            ...event
          }) => ({
            ...event,
            message: event.message.slice(0, 2000),
          })
        ),
    }),
  })
  const body: unknown = await response.json().catch(() => undefined)
  if (!response.ok) {
    const message =
      typeof body === "object" && body !== null && "error" in body
        ? String(body.error)
        : `Self-assessment failed (HTTP ${response.status}).`
    throw new Error(message)
  }
  return body as SelfAssessment
}

function Friction({ host }: { readonly host: HostRuntime }) {
  const { friction } = host
  const events = useSyncExternalStore(
    friction.subscribe,
    friction.getEvents,
    friction.getEvents
  )
  const summary = friction.getSummary()
  const turn = latestTurn(events)
  const [assessing, setAssessing] = useState(false)
  const [assessError, setAssessError] = useState<string>()

  async function assess() {
    setAssessing(true)
    setAssessError(undefined)
    try {
      const result = await requestAssessment(turn)
      friction.recordAssessment({
        ...result,
        timestamp: Date.now(),
        prompt: turn.findLast((event) => event.prompt)?.prompt ?? "(unknown)",
      })
    } catch (error) {
      setAssessError(error instanceof Error ? error.message : String(error))
    } finally {
      setAssessing(false)
    }
  }

  const codes = Object.entries(summary.byErrorCode).toSorted(
    ([, a], [, b]) => b - a
  )
  return (
    <Section
      title="Friction log"
      action={
        <div className="flex items-center gap-1">
          <Button
            size="xs"
            variant="outline"
            disabled={assessing || turn.length === 0}
            onClick={assess}
          >
            <SparklesIcon />
            {assessing ? "Assessing…" : "Self-assess"}
          </Button>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="Clear friction log"
            disabled={events.length === 0}
            onClick={() => friction.clear()}
          >
            <Trash2Icon />
          </Button>
        </div>
      }
    >
      <div className="grid grid-cols-3 gap-1.5">
        <Metric
          label="rejected writes"
          value={String(summary.rejectedWrites)}
        />
        <Metric
          label="frame errors"
          value={String(summary.streamFrameErrors)}
        />
        <Metric label="events" value={String(summary.totalEvents)} />
      </div>
      {codes.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {codes.map(([code, total]) => (
            <Badge key={code} variant="outline" className="font-mono">
              {code} × {total}
            </Badge>
          ))}
        </div>
      ) : null}
      {assessError ? (
        <p className="text-xs text-destructive">{assessError}</p>
      ) : null}
      {events.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          No friction yet. Rejected tool calls and stream errors appear here.
        </p>
      ) : (
        <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto">
          {events.toReversed().map((event) => (
            <li
              key={event.id}
              className="flex flex-col gap-0.5 rounded-md border bg-card px-2 py-1.5 text-xs"
            >
              <div className="flex items-center gap-1.5 font-mono text-[11px]">
                <span
                  className={
                    event.kind === "self_assessment"
                      ? "text-primary"
                      : "text-destructive"
                  }
                >
                  {event.kind}
                </span>
                {event.toolName ? (
                  <span className="text-muted-foreground">
                    {event.toolName}
                  </span>
                ) : null}
                {event.errorCode ? <span>{event.errorCode}</span> : null}
                {event.line != null ? (
                  <span className="text-muted-foreground">
                    {event.line}:{event.column ?? 1}
                  </span>
                ) : null}
              </div>
              <p className="break-words text-muted-foreground">
                {event.message}
              </p>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-1">
        <Button
          size="xs"
          variant="ghost"
          disabled={events.length === 0}
          onClick={() => copy(friction.exportJson())}
        >
          <CopyIcon />
          Copy JSON
        </Button>
        <Button
          size="xs"
          variant="ghost"
          disabled={events.length === 0}
          onClick={() => copy(friction.exportMarkdown())}
        >
          <CopyIcon />
          Copy Markdown
        </Button>
      </div>
    </Section>
  )
}

/** Host runtime and safety: telemetry, grants, escape probes and friction. */
function RuntimePanel(props: RuntimePanelProps) {
  return (
    <div className="flex min-w-0 flex-col gap-5 p-3">
      <IngredientReference />
      <details className="rounded-md border p-3">
        <summary className="cursor-pointer rounded-sm py-1 text-xs font-semibold hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          Runtime diagnostics
        </summary>
        <div className="mt-4 flex flex-col gap-4">
          <Telemetry {...props} />
          <Separator />
          <Sandbox />
          <Separator />
          <Friction host={props.host} />
        </div>
      </details>
    </div>
  )
}

export { RuntimePanel }
export type { RuntimePanelProps }
