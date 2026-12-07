import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react"
import {
  renderTree,
  type CatalogCommand,
  type RenderErrorInfo,
} from "@ts0/react"
import { components } from "./catalog/components"
import type { catalog } from "./catalog/workbench-catalog"
import {
  controllerSource,
  dryRunController,
  type ReplayRow,
} from "./dom/triage-scope"
import {
  compileInitialViews,
  compileRank,
  compileSlot,
  executionLimits,
  rankIncidents,
  type HealTrace,
  type SlotState,
  type SlotViews,
  type ViewData,
} from "./guests/programs"
import {
  rankSource,
  slotLabels,
  slots,
  widgetSources,
  type Slot,
} from "./guests/sources"
import {
  Diagnostic,
  ImportPills,
  Lab,
  type EditorResult,
  type EditorTarget,
} from "./lab"
import {
  createWorkbenchState,
  reduceWorkbench,
  regions,
  scenarios,
  statuses,
  tiers,
  type Filters,
  type Scenario,
} from "./state/workbench-store"
import { triageData, useTriage } from "./use-triage"
import { useWidgets, type Mode } from "./use-widgets"

const defaultSources = {
  ...widgetSources,
  rank: rankSource,
  dom: controllerSource,
}
const defaultRank = compileRank(rankSource)
const weightLabels = {
  arrWeight: "ARR exposure",
  slaWeight: "SLA urgency",
  errorWeight: "Error rate",
} as const
const facetOptions = { region: regions, tier: tiers, status: statuses } as const
const modes = {
  operate: "Operate",
  stream: "Stream widgets",
  heal: "Self-heal",
} as const

function Skeleton({ slot, waitingFor }: { slot: Slot; waitingFor?: string }) {
  return (
    <section
      className={`skeleton skeleton--${slot}`}
      aria-busy="true"
      aria-label={`Loading ${slotLabels[slot].toLowerCase()}`}
    >
      <strong>{slotLabels[slot]}</strong>
      {waitingFor ? <small>{waitingFor}</small> : <span />}
      <span />
      <span />
    </section>
  )
}

function SlotFailure({ error }: { error: unknown }) {
  if (
    typeof error === "object" &&
    error !== null &&
    "category" in error &&
    "code" in error &&
    !(error instanceof Error)
  ) {
    const { code, category, message, span } = error as RenderErrorInfo
    return (
      <div className="diagnostic">
        <strong>{code}</strong>
        <span>
          {category}
          {span && ` · ${span.line}:${span.column}`}
        </span>
        <p>{message}</p>
      </div>
    )
  }
  return <Diagnostic error={error} />
}

function HealLog({ trace }: { trace: readonly HealTrace[] }) {
  return (
    <section className="report" aria-labelledby="heal-title">
      <h2 id="heal-title">Self-healing trace</h2>
      <ol className="heal-trace">
        {trace.map(({ slot, attempt, status, error }, index) => (
          <li key={index}>
            <strong>{slotLabels[slot]}</strong>
            <span>
              Attempt {attempt} · {status}
            </span>
            {error && <SlotFailure error={error} />}
          </li>
        ))}
      </ol>
      {trace.length === 0 && (
        <p className="muted">Waiting for the widget generators…</p>
      )}
    </section>
  )
}

function ReplayReport({ replay }: { replay: ReplayRow[] }) {
  const matches = replay.filter((check) => check.matches).length
  return (
    <section className="report" aria-label="Headless replay results">
      <h2>
        Headless replay{" "}
        <span
          className={
            matches === replay.length ? "success-text" : "failure-text"
          }
        >
          {Math.round((matches / replay.length) * 100)}% match
        </span>
      </h2>
      <div className="replay-checks">
        {replay.map(({ label, expected, replayed, matches }) => (
          <details key={label}>
            <summary>
              <span>{label}</span>{" "}
              <strong className={matches ? "success-text" : "failure-text"}>
                {matches ? "Match" : "Mismatch"}
              </strong>
            </summary>
            <div className="replay-columns">
              <div>
                <h3>Browser</h3>
                <pre>{expected}</pre>
              </div>
              <div>
                <h3>Headless</h3>
                <pre>{replayed}</pre>
              </div>
            </div>
          </details>
        ))}
      </div>
    </section>
  )
}

function useSlot(
  slot: Slot,
  widget: SlotState | undefined,
  data: ViewData,
  onCommand: (command: CatalogCommand<typeof catalog>) => void,
  failure: unknown,
  waitingFor?: string
) {
  const view = widget?.view
  const accepted = widget?.accepted
  const result = useMemo(() => {
    if (!view) {
      return undefined
    }
    try {
      return {
        tree: accepted?.data === data ? accepted.tree : view.render(data),
      }
    } catch (error) {
      return { error }
    }
  }, [view, accepted, data])
  const node = useMemo(() => {
    if (result === undefined) {
      return failure ? (
        <SlotFailure error={failure} />
      ) : (
        <Skeleton slot={slot} waitingFor={waitingFor} />
      )
    }
    return "error" in result ? (
      <SlotFailure error={result.error} />
    ) : (
      renderTree(result.tree, components, { onCommand })
    )
  }, [result, slot, onCommand, failure, waitingFor])
  return { node, result }
}

function Workbench() {
  const [state, dispatch] = useReducer(reduceWorkbench, undefined, () =>
    createWorkbenchState()
  )
  const [live, setLive] = useState(false)
  const [mode, setMode] = useState<Mode>("operate")
  const [speed, setSpeed] = useState(280)
  const [runId, setRunId] = useState(0)
  const [labOpen, setLabOpen] = useState(false)
  const [sources, setSources] = useState(defaultSources)
  const [views, setViews] = useState(compileInitialViews)
  const [overrides, setOverrides] = useState<{
    runId: number
    views: SlotViews
  }>()
  const [rank, setRank] = useState(() => defaultRank)
  const queuePane = useRef<HTMLElement>(null)
  const split = useRef<HTMLDivElement>(null)
  const detail = useRef<HTMLDivElement>(null)
  const [share, setShare] = useState(64)
  const inspectDetail = useCallback(() => detail.current?.focus(), [])
  const onCommand = useCallback(
    (command: CatalogCommand<typeof catalog>) =>
      dispatch({ type: "command", command }),
    []
  )

  useEffect(() => {
    if (live) {
      const timer = setInterval(() => dispatch({ type: "tick" }), 500)
      return () => clearInterval(timer)
    }
  }, [live])

  const { incidents, filters, weights, selectedId } = state
  const ranking = useMemo(() => {
    const input = { incidents, filters, weights, selectedId }
    try {
      return rankIncidents(rank, input)
    } catch (error) {
      return { ...rankIncidents(defaultRank, input), error }
    }
  }, [rank, incidents, filters, weights, selectedId])
  const delivery = useWidgets(mode, runId, sources, ranking.data, speed)
  const activeViews =
    mode === "operate"
      ? views
      : {
          ...delivery?.views,
          ...(overrides?.runId === runId ? overrides.views : {}),
        }
  const kpis = useSlot(
    "kpis",
    activeViews.kpis,
    ranking.data,
    onCommand,
    delivery?.errors.kpis,
    mode === "stream" && sources.kpis === widgetSources.kpis
      ? "Waiting for SLA policy"
      : undefined
  )
  const queue = useSlot(
    "queue",
    activeViews.queue,
    ranking.data,
    onCommand,
    delivery?.errors.queue
  )
  const breakdown = useSlot(
    "breakdown",
    activeViews.breakdown,
    ranking.data,
    onCommand,
    delivery?.errors.breakdown
  )
  const inspector = useSlot(
    "inspector",
    activeViews.inspector,
    ranking.data,
    onCommand,
    delivery?.errors.inspector
  )
  const rendered = { kpis, queue, breakdown, inspector }
  const triage = useTriage(
    queuePane,
    ranking.data,
    queue.node,
    sources.dom,
    onCommand,
    inspectDetail
  )
  const {
    handleKey,
    layout,
    announcement,
    error,
    replay,
    runReplay,
    turnCount,
  } = triage
  const selectedIncident = state.incidents.find(({ id }) => id === selectedId)
  const scenario = scenarios[state.scenario]

  function begin(next: Mode, replaySpeed = speed) {
    setSpeed(replaySpeed)
    setMode(next)
    setRunId((id) => id + 1)
  }

  function applySource(target: EditorTarget, source: string): EditorResult {
    const started = performance.now()
    let compileMs: number | undefined
    try {
      if (target === "rank") {
        const next = compileRank(source)
        compileMs = performance.now() - started
        rankIncidents(next, state)
        setRank(() => next)
        setSources((current) => ({ ...current, rank: source }))
        return {
          accepted: {
            imports: next.imports,
            compileMs,
            executionMs: performance.now() - started - compileMs,
          },
        }
      }
      if (target === "dom") {
        const {
          program,
          compileMs: elapsed,
          executionMs,
        } = dryRunController(source, triageData(ranking.data), (time) => {
          compileMs = time
        })
        setSources((current) => ({ ...current, dom: source }))
        return {
          accepted: {
            imports: program.imports,
            compileMs: elapsed,
            executionMs,
          },
        }
      }
      const current = activeViews[target]
      const result = rendered[target].result
      if (current?.source === source && result !== undefined) {
        return "error" in result
          ? { error: result.error }
          : { accepted: { imports: current.view.imports } }
      }
      const view = compileSlot(source)
      compileMs = performance.now() - started
      const data = ranking.data
      const widget = {
        source,
        view,
        accepted: { data, tree: view.render(data) },
      }
      if (source !== sources[target]) {
        setViews((current) => ({ ...current, [target]: widget }))
        setSources((current) => ({ ...current, [target]: source }))
        if (mode !== "operate") {
          setOverrides((previous) => ({
            runId,
            views: {
              ...(previous?.runId === runId ? previous.views : {}),
              [target]: widget,
            },
          }))
        }
      }
      return {
        accepted: {
          imports: view.imports,
          compileMs,
          executionMs: performance.now() - started - compileMs,
        },
      }
    } catch (error) {
      const executionMs =
        compileMs === undefined
          ? undefined
          : performance.now() - started - compileMs
      return {
        error,
        compileMs: compileMs ?? performance.now() - started,
        executionMs,
      }
    }
  }

  function resize(value: number) {
    const bounded = Math.max(43, Math.min(72, Math.round(value)))
    split.current?.style.setProperty("--queue-share", `${bounded}%`)
    setShare(bounded)
  }

  function changeFacet(key: keyof typeof facetOptions, value: string) {
    dispatch({ type: "filters", filters: { [key]: value } as Partial<Filters> })
  }

  return (
    <>
      <header className="topbar">
        <div className="brand">
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <path d="M3 12h4l3-6 4 12 3-6h4" />
          </svg>
          <span>Ops Workbench</span>
        </div>
        <div className="topbar-actions">
          <span className="fixture-label">
            Simulated telemetry · Tick {state.tick}
          </span>
          <button
            type="button"
            className="button button--secondary"
            aria-pressed={live}
            onClick={() => setLive((running) => !running)}
          >
            <span className={`feed-dot ${live ? "feed-dot--live" : ""}`} />
            {live ? "Pause feed" : "Start live feed"}
          </button>
          <button
            type="button"
            className="button button--primary"
            onClick={() => setLabOpen(true)}
          >
            Code &amp; sandbox
          </button>
        </div>
      </header>
      <main>
        <div className="workspace-title">
          <div>
            <h1>{scenario.title}</h1>
            <p>{scenario.description}</p>
          </div>
          <label className="scenario-select">
            Scenario
            <select
              value={state.scenario}
              onChange={(event) =>
                dispatch({
                  type: "scenario",
                  scenario: event.target.value as Scenario,
                })
              }
            >
              {Object.entries(scenarios).map(([id, item]) => (
                <option value={id} key={id}>
                  {item.title}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="mode-bar">
          <div className="mode-controls" aria-label="Widget mode">
            {Object.entries(modes).map(([id, label]) => (
              <button
                type="button"
                key={id}
                aria-pressed={mode === id}
                onClick={() => begin(id as Mode)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="mode-right">
            <label>
              Replay speed
              <select
                value={speed}
                onChange={(event) => begin(mode, Number(event.target.value))}
              >
                <option value={550}>0.5×</option>
                <option value={280}>1×</option>
                <option value={100}>3×</option>
              </select>
            </label>
            <button
              type="button"
              className="button button--secondary"
              disabled={!state.undo.length}
              onClick={() => dispatch({ type: "undo" })}
            >
              Undo
            </button>
            <button
              type="button"
              className="button button--secondary"
              onClick={() => dispatch({ type: "reset" })}
            >
              Reset
            </button>
          </div>
        </div>
        {kpis.node}
        <section
          className="control-panel"
          aria-label="Queue filters and risk weights"
        >
          <div className="filters">
            <label className="search">
              Search
              <input
                type="search"
                value={filters.search}
                placeholder="Incident, account, or tag"
                onChange={(event) =>
                  dispatch({
                    type: "filters",
                    filters: { search: event.target.value },
                  })
                }
              />
            </label>
            {(Object.keys(facetOptions) as (keyof typeof facetOptions)[]).map(
              (key) => (
                <label key={key} className="facet">
                  {key}
                  <select
                    value={filters[key]}
                    onChange={(event) => changeFacet(key, event.target.value)}
                  >
                    <option value="all">
                      All {key === "status" ? "statuses" : key + "s"}
                    </option>
                    {facetOptions[key].map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </label>
              )
            )}
            <label className="min-risk">
              Min. risk <output>{filters.minRiskScore}</output>
              <input
                type="range"
                min="0"
                max="100"
                step="5"
                value={filters.minRiskScore}
                onChange={(event) =>
                  dispatch({
                    type: "filters",
                    filters: { minRiskScore: Number(event.target.value) },
                  })
                }
              />
            </label>
            <button
              type="button"
              className="button button--secondary clear-filters"
              onClick={() => onCommand({ type: "clearFilters" })}
            >
              Clear filters
            </button>
          </div>
          <div className="weights">
            <h2>Risk weights</h2>
            {(Object.keys(weightLabels) as (keyof typeof weightLabels)[]).map(
              (key) => (
                <label key={key}>
                  {weightLabels[key]} <output>{weights[key]}</output>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={weights[key]}
                    onChange={(event) =>
                      dispatch({
                        type: "weight",
                        key,
                        value: Number(event.target.value),
                      })
                    }
                  />
                </label>
              )
            )}
          </div>
        </section>
        <div ref={split} className="split">
          <section
            ref={queuePane}
            className="queue-pane"
            aria-label="Triage pane"
            tabIndex={0}
            onKeyDown={handleKey}
          >
            <div className="queue-tools">
              <span className="density">
                {layout
                  ? `${layout.density} · ${Math.round(layout.width)} px`
                  : "Measuring pane…"}
              </span>
              <span className="shortcuts">
                <kbd>j</kbd> <kbd>k</kbd> move <kbd>Enter</kbd> inspect{" "}
                <kbd>e</kbd> escalate <kbd>c</kbd> clear
              </span>
            </div>
            {queue.node}
            <div
              className="queue-projection"
              aria-label="Guest projections"
              aria-hidden={!layout}
            >
              <span>Selected risk</span>
              <span className="projection-risk" />
              <span>SLA remaining</span>
              <span className="projection-sla" />
            </div>
            <div className="queue-runtime">
              <span role="status">
                {announcement || "Keyboard ready from any incident row"}
              </span>
              <button
                type="button"
                className="button button--secondary"
                disabled={turnCount === 0}
                onClick={runReplay}
              >
                Replay Headless
              </button>
            </div>
            {error != null && <Diagnostic error={error} />}
          </section>
          <div
            className="split-handle"
            role="separator"
            aria-label="Resize triage pane"
            aria-orientation="vertical"
            aria-valuemin={43}
            aria-valuemax={72}
            aria-valuenow={share}
            tabIndex={0}
            onPointerDown={(event) =>
              event.currentTarget.setPointerCapture(event.pointerId)
            }
            onPointerMove={(event) => {
              if (
                event.currentTarget.hasPointerCapture(event.pointerId) &&
                split.current
              ) {
                const box = split.current.getBoundingClientRect()
                resize(((event.clientX - box.left) * 100) / box.width)
              }
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                event.preventDefault()
                resize(share + (event.key === "ArrowLeft" ? -3 : 3))
              }
            }}
          >
            <span />
          </div>
          <div className="details-column">
            <div
              className="detail-focus"
              ref={detail}
              tabIndex={-1}
              aria-label={
                selectedIncident
                  ? `Selected incident ${selectedIncident.id}`
                  : "Selected incident"
              }
            >
              {inspector.node}
            </div>
            {breakdown.node}
          </div>
        </div>
        <section className="runtime" aria-label="Guest execution telemetry">
          <div>
            <h2>Guest execution</h2>
            <p className="code-line">
              <span>Tick {state.tick}</span>
              <span>
                Rank {ranking.metrics.fuelUsed.toLocaleString("en-US")} fuel
              </span>
              <span>
                {ranking.metrics.peakMemory.toLocaleString("en-US")} peak memory
              </span>
            </p>
            <p>
              Engine units per rank call · limits{" "}
              {executionLimits.maxFuel.toLocaleString("en-US")} fuel /{" "}
              {executionLimits.maxMemory.toLocaleString("en-US")} memory
            </p>
          </div>
          <details>
            <summary>Program &amp; widget imports</summary>
            <h3>Risk formula</h3>
            <ImportPills imports={rank.imports} />
            {slots.map((slot) => (
              <div key={slot}>
                <h3>{slotLabels[slot]}</h3>
                <ImportPills imports={activeViews[slot]?.view.imports ?? []} />
              </div>
            ))}
          </details>
        </section>
        {"error" in ranking && <SlotFailure error={ranking.error} />}
        {mode === "heal" && <HealLog trace={delivery?.trace ?? []} />}
        {replay && <ReplayReport replay={replay} />}
        <section className="report audit" aria-label="Action audit">
          <h2>Action audit</h2>
          {state.audit.length ? (
            <ol>
              {state.audit.map(({ id, label }) => (
                <li key={id}>
                  <span>#{id}</span>
                  {label}
                </li>
              ))}
            </ol>
          ) : (
            <p className="muted">
              Queue actions and filter changes appear here.
            </p>
          )}
        </section>
      </main>
      <Lab
        open={labOpen}
        onClose={() => setLabOpen(false)}
        sources={sources}
        apply={applySource}
        reset={(target) => defaultSources[target]}
        triage={triageData(ranking.data)}
      />
    </>
  )
}

export { Workbench }
