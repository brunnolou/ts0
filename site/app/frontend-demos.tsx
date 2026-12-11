"use client"

import { useRef, useState, type ReactNode } from "react"
import type { Data } from "@ts0/core"
import type { CatalogRegistry } from "@ts0/react"
import { type LabExample, widgets } from "./examples"
import { control, panel, panelHeading, Stage, type Run } from "./lab-stage"
import "./ui-sdk/workbench.css"

const data = {
  orders: 1284,
  trend: [12, 19, 15, 27, 22, 32, 28, 38, 33, 45, 41, 52],
  capacity: 76,
  region: "EU West",
}
const widgetLabels = {
  volume: "Orders today",
  trend: "Order volume",
  capacity: "Capacity used",
  region: "Serving region",
}
const registry = {
  BigNumber: ({ count }: { count: number }) => (
    <p className="mt-1 font-mono text-2xl font-medium text-ink sm:text-3xl">
      {count.toLocaleString("en-US")}
    </p>
  ),
  Trend: ({ points }: { points: readonly number[] }) => (
    <svg
      viewBox="0 0 124 44"
      role="img"
      aria-label="Order volume over twelve intervals"
      className="mt-2 h-10 w-full"
    >
      <path d="M1 43H123" className="stroke-rule" fill="none" />
      <polyline
        points={points
          .map((v, i) => `${1 + i * 11},${43 - v * 0.74}`)
          .join(" ")}
        fill="none"
        className="stroke-accent"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  ),
  Capacity: ({ used }: { used: number }) => (
    <>
      <p className="mt-1 font-mono text-xl text-ink">{used}%</p>
      <svg
        aria-hidden="true"
        viewBox="0 0 100 4"
        preserveAspectRatio="none"
        className="mt-2 h-1.5 w-full"
      >
        <rect width="100" height="4" className="fill-rule" />
        <rect width={used} height="4" className="fill-accent" />
      </svg>
    </>
  ),
  Location: ({ name }: { name: string }) => (
    <p className="mt-3 flex items-center gap-2 text-sm font-medium">
      <span aria-hidden="true" className="size-2 bg-accent" />
      {name}
    </p>
  ),
}

function DashboardDemo({ example }: { example: LabExample }) {
  const [views, setViews] = useState<Record<string, ReactNode>>({})
  const [loading, setLoading] = useState(false)
  async function run({ fromEditor, signal, chunks, timedEvents }: Run) {
    try {
      const { defineCatalog, streamTsxSections, renderTree, prop } =
        await import("@ts0/react")
      signal.throwIfAborted()
      const catalog = defineCatalog({
        components: {
          BigNumber: { props: { count: prop.number() } },
          Trend: { props: { points: prop.array(prop.number()) } },
          Capacity: { props: { used: prop.number() } },
          Location: { props: { name: prop.string() } },
        },
      })
      const components = registry satisfies CatalogRegistry<typeof catalog>
      const sections = streamTsxSections(chunks(), {
        catalog,
        slots: widgets.map(([id]) => id),
        data,
        signal,
      })
      const nextViews: Record<string, ReactNode> | undefined = fromEditor
        ? {}
        : undefined
      for await (const event of timedEvents(sections, (event) => {
        if (event.type === "layout") {
          return undefined
        }
        const label = widgetLabels[event.id as keyof typeof widgetLabels]
        return event.type === "section-error"
          ? `${label ?? "Stream"} (failed)`
          : label
      })) {
        signal.throwIfAborted()
        if (event.type === "section-error") {
          throw { ...event.error, span: event.documentSpan }
        }
        if (event.type === "section") {
          const widget = renderTree(event.tree, components)
          if (nextViews) {
            nextViews[event.id] = widget
          } else {
            setViews((prior) => ({ ...prior, [event.id]: widget }))
          }
        }
      }
      if (nextViews && !signal.aborted) {
        if (Object.keys(nextViews).length === 0) {
          throw new Error("Write a fenced TSX section to preview a widget.")
        }
        setViews(nextViews)
      }
    } finally {
      if (!signal.aborted) {
        setLoading(false)
      }
    }
  }
  return (
    <Stage
      example={example}
      run={run}
      reset={(fromEditor) => {
        if (!fromEditor) {
          setViews({})
          setLoading(true)
        }
      }}
    >
      <span role="status" className="sr-only">
        {loading ? "Loading dashboard widgets" : ""}
      </span>
      <div
        role="group"
        aria-label="Operations dashboard"
        className="grid w-full grid-cols-2 gap-2.5"
      >
        {widgets.map(([id]) => {
          const view = views[id]
          const pending = loading && !view
          return (
            <div
              key={id}
              data-dashboard-slot={id}
              aria-busy={pending || undefined}
              className={`min-h-24 min-w-0 border border-ink/60 bg-paper p-3 aria-busy:border-rule ${view || pending ? "" : "invisible"}`}
            >
              <h5 className="text-xs text-muted">{widgetLabels[id]}</h5>
              {view ??
                (pending && (
                  <div
                    aria-hidden="true"
                    className="mt-2 h-6 w-20 max-w-full bg-rule motion-safe:animate-pulse"
                  />
                ))}
            </div>
          )
        })}
      </div>
    </Stage>
  )
}

const priorityData = {
  labels: {
    P0: "Restore checkout webhook",
    P1: "Stabilize browser smoke",
    P2: "Publish release notes",
  },
}
const priorityHint =
  "Drag a row, or press Space and arrow keys. P0 stays pinned."

function priorityOrder(state: Data | undefined): readonly Data[] {
  return state &&
    typeof state === "object" &&
    "order" in state &&
    Array.isArray(state.order)
    ? state.order
    : []
}

function UiSdkDemo({ example }: { example: LabExample }) {
  const [queue, setQueue] = useState<ReactNode>(null)
  const [status, setStatus] = useState(priorityHint)
  const revision = useRef(0)

  async function run({ source, fromEditor, signal, reportIssue, ts0 }: Run) {
    const [{ Ts0View }, { compileUiSdkView, createUiSdkCatalog }] =
      await Promise.all([import("@ts0/react"), import("@ts0/ui-sdk")])
    signal.throwIfAborted()
    const ui = createUiSdkCatalog({ allow: ["Button"] })
    const { view, components } = ts0("Compile", () =>
      compileUiSdkView(source, {
        ui,
        limits: { maxFuel: 100_000, maxMemory: 65_536 },
        moduleName: example.file,
      })
    )
    const initialState = view.initialState?.(priorityData)
    if (fromEditor) {
      view.render(priorityData, initialState ?? null)
    }
    let previousOrder = priorityOrder(initialState)
    setStatus(priorityHint)
    setQueue(
      <Ts0View
        key={++revision.current}
        view={view}
        data={priorityData}
        defaultState={initialState}
        components={components}
        onError={reportIssue}
        onStateChange={(state, action) => {
          const order = priorityOrder(state)
          if (action.type === "undo") {
            setStatus("Restored previous order.")
          } else if (
            action.type === "reorder" &&
            (order.length !== previousOrder.length ||
              order.some((key, index) => key !== previousOrder[index]))
          ) {
            setStatus("Order updated · Undo available.")
          }
          previousOrder = order
        }}
      />
    )
  }

  return (
    <Stage
      example={example}
      run={run}
      reset={(fromEditor) => {
        if (!fromEditor) {
          setQueue(null)
          setStatus(priorityHint)
        }
      }}
    >
      <div className={panel}>
        <h5 className={panelHeading}>Priority queue</h5>
        <div className="ui-sdk-preview min-w-0 p-4">
          {queue}
          <p role="status" className="mt-3 text-xs text-accent">
            {status}
          </p>
        </div>
      </div>
    </Stage>
  )
}

const checks = [
  { name: "Open cart", failed: false },
  { name: "Change quantity", failed: false },
  { name: "Add shipping address", failed: false },
  { name: "Choose delivery", failed: false },
  { name: "Apply store credit", failed: true },
  { name: "Calculate tax", failed: false },
  { name: "Authorize payment", failed: false },
  { name: "Issue receipt", failed: false },
  { name: "Refund an order", failed: true },
]

function DomDemo({ example }: { example: LabExample }) {
  const list = useRef<HTMLOListElement>(null)
  const [jump, setJump] = useState<(() => void) | null>(null)
  const [selected, setSelected] = useState<string | null>(null)

  async function run({ source, signal, reportIssue, ts0, host }: Run) {
    const [{ compile }, { createBrowserDriver, createDomScope }] =
      await Promise.all([import("@ts0/core"), import("@ts0/dom")])
    signal.throwIfAborted()
    if (!list.current) {
      throw new Error("The test results are unavailable.")
    }
    const scope = createDomScope(createBrowserDriver(), {
      slots: {},
      validateState(value) {
        if (
          value === null ||
          (typeof value === "string" &&
            checks.some((check) => check.name === value))
        ) {
          return value
        }
        throw new Error("Expected a test name.")
      },
      validateEffect() {
        throw new Error("The test navigator has no host effects.")
      },
    })
    signal.addEventListener("abort", () => scope.dispose(), { once: true })
    for (const row of list.current.querySelectorAll<HTMLLIElement>(
      "li[data-check]"
    )) {
      scope.attach(row.dataset.check!, row, { scroll: true })
    }
    const rule = ts0("Compile", () =>
      compile(source, {
        imports: {
          "@ts0/dom/guest": {
            scrollIntoView: (...args) =>
              host(() => scope.imports.scrollIntoView(...args)),
          },
        },
      })
    )
    function nextFailure() {
      if (signal.aborted) {
        return
      }
      try {
        const previous = scope.currentRevision()?.state ?? null
        const revision = scope.run(
          { kind: "user-event" },
          () =>
            ts0("Last guest call", () =>
              rule.call("nextFailure", [checks, previous])
            ),
          () => ({})
        )
        scope.flush(revision)
        setSelected(revision.state)
        reportIssue()
      } catch (error) {
        reportIssue(error)
      }
    }
    setSelected(null)
    setJump(() => nextFailure)
  }

  function reset(fromEditor: boolean) {
    setJump(null)
    if (!fromEditor) {
      setSelected(null)
      if (list.current) {
        list.current.scrollTop = 0
      }
    }
  }

  return (
    <Stage example={example} run={run} reset={reset}>
      <div className={panel}>
        <h5 className={panelHeading}>Checkout test run</h5>
        <ol
          ref={list}
          aria-label="Test results"
          tabIndex={0}
          className="h-36 overflow-y-auto overscroll-contain"
        >
          {checks.map((check) => (
            <li
              key={check.name}
              data-check={check.name}
              aria-current={selected === check.name || undefined}
              className="flex items-baseline justify-between gap-3 border-b border-rule px-4 py-3 text-sm last:border-b-0 aria-current:bg-brand/15"
            >
              <span>{check.name}</span>
              <span className={check.failed ? "font-semibold" : "text-muted"}>
                {check.failed ? "Failed" : "Passed"}
              </span>
            </li>
          ))}
        </ol>
        <div className="border-t border-rule px-4 py-3">
          <button
            type="button"
            className={control}
            disabled={!jump}
            onClick={jump ?? undefined}
          >
            Next failure
          </button>
          <span className="sr-only" role="status">
            {selected ? `Failed test: ${selected}` : ""}
          </span>
        </div>
      </div>
    </Stage>
  )
}

export { DashboardDemo, UiSdkDemo, DomDemo }
