"use client"

import { compileTsxView } from "@ts0/react"
import type { Data } from "@ts0/core"
import { createAgent, type AgentStep } from "@ui-sdk/react/agent"
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { BrandText } from "../brand"
import { CodeBlock } from "../compare/shared"
import { duration } from "../lab-stage"
import {
  buttonClass,
  releaseCatalog,
  releaseComponents,
  releaseData,
  seatCatalog,
  seatComponents,
  seatData,
  SeatFocus,
} from "./catalogs"
import { fieldOf, GuestView } from "./guest-view"
import { releaseHost, releaseSource, seatHost, seatSource } from "./snippets"

const configuratorLabels = new Set([
  "Release configurator",
  "Target environment",
  "Canary rollout",
  "Approval signed",
  "Undo",
  "Reset to defaults",
])

const agentActions: { label: string; steps: AgentStep[] }[] = [
  {
    label: "1. Try blocked transition",
    steps: [
      { ref: "Release configurator", action: "setValue", args: ["review"] },
    ],
  },
  {
    label: "2. Approve & enter Review",
    steps: [
      { ref: "Approval signed", action: "setChecked", args: [true] },
      { ref: "Release configurator", action: "setValue", args: ["review"] },
    ],
  },
  {
    label: "3. Reset via Undo",
    steps: [{ ref: "Undo", action: "press" }],
  },
]

type Agent = ReturnType<typeof createAgent>
const PageAgent = createContext<{
  agent: Agent | null
  release: Data
  setRelease: (state: Data) => void
  readRelease: () => Data
} | null>(null)

function UiSdkPageBridge({ children }: { children: ReactNode }) {
  const [agent, setAgent] = useState<Agent | null>(null)
  const [release, setRelease] = useState<Data>(null)
  const committed = useRef<Data>(null)
  const publish = useCallback((state: Data) => {
    committed.current = state
    setRelease(state)
  }, [])
  const readRelease = useCallback(() => committed.current, [])
  const bridge = useRef<Agent | null>(null)
  useEffect(() => {
    bridge.current ??= createAgent()
    setAgent(bridge.current)
  }, [])
  return (
    <PageAgent.Provider
      value={{ agent, release, setRelease: publish, readRelease }}
    >
      {children}
    </PageAgent.Provider>
  )
}

function Telemetry({ values }: { values: Record<string, string | number> }) {
  return (
    <dl
      aria-label="Demo telemetry"
      className="grid grid-cols-2 gap-3 border-t border-rule bg-paper px-4 py-3 text-xs sm:grid-cols-4 sm:px-5"
    >
      {Object.entries(values).map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="leading-snug text-muted">{label}</dt>
          <dd className="mt-1 font-mono text-sm tabular-nums text-ink">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

type DemoCode = { name: string; file: string; source: string }

function DemoFrame({
  title,
  level,
  description,
  children,
  reset,
  host,
  guest,
}: {
  title: string
  level: string
  description: ReactNode
  children: ReactNode
  reset: () => void
  host: DemoCode
  guest: DemoCode
}) {
  const [showHost, setShowHost] = useState(false)
  const code = showHost ? host : guest
  return (
    <article aria-label={title} className="min-w-0 border border-rule bg-face">
      <header className="border-b border-rule px-4 py-4 sm:px-5">
        <p className="font-mono text-[11px] uppercase text-accent">{level}</p>
        <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-xl font-medium tracking-tight">{title}</h3>
          <button type="button" className={buttonClass} onClick={reset}>
            Reset
          </button>
        </div>
        <p className="mt-2 max-w-[70ch] text-sm leading-relaxed text-muted">
          {description}
        </p>
      </header>
      {children}
      <div
        role="group"
        aria-label="Source code"
        className="flex flex-wrap gap-2 border-t border-rule px-4 py-2 sm:px-5"
      >
        {[guest, host].map(({ name }, index) => (
          <button
            key={name}
            type="button"
            aria-pressed={showHost === (index === 1)}
            className="border border-transparent px-2 py-1 text-xs font-medium hover:text-accent focus-visible:outline-2 focus-visible:outline-accent aria-pressed:border-rule aria-pressed:bg-paper"
            onClick={() => setShowHost(index === 1)}
          >
            {name}
          </button>
        ))}
      </div>
      <CodeBlock
        label={`${showHost ? "Host" : "Guest"} · ${code.file}`}
        source={code.source}
      />
    </article>
  )
}

function ReleaseConfiguratorDemo() {
  const { agent, setRelease } = useContext(PageAgent)!
  const [compiled, setCompiled] = useState<{
    view: ReturnType<typeof compileRelease>
    elapsed: number
  } | null>(null)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    if (agent) {
      const start = performance.now()
      const view = compileRelease()
      setCompiled({ view, elapsed: performance.now() - start })
    }
  }, [agent])

  return (
    <DemoFrame
      title="Catalog composition: Release configurator"
      level="Level 1 · @ui-sdk/react"
      description={
        <>
          Combines <code>Tabs</code>, <code>Select</code>, <code>Slider</code>,
          <code> Switch</code>, and <code>Button</code> from{" "}
          <code>@ui-sdk/react</code>. The guest reducer computes live risk and
          blocks entering <strong>Review</strong> whenever production canary
          exceeds 50% without sign-off.
        </>
      }
      reset={() => setRevision((value) => value + 1)}
      guest={{
        name: "Guest TSX",
        file: "release-configurator.ts0.tsx",
        source: releaseSource,
      }}
      host={{
        name: "Host catalog",
        file: "configurator-catalog.ts",
        source: releaseHost,
      }}
    >
      {compiled ? (
        <ReleaseView key={revision} compiled={compiled} publish={setRelease} />
      ) : (
        <p role="status" className="p-4 text-sm text-muted">
          Loading the configurator…
        </p>
      )}
    </DemoFrame>
  )
}

function compileRelease() {
  const view = compileTsxView(releaseSource, { catalog: releaseCatalog })
  if (!view.initialState) {
    throw new Error("The release configurator requires a guest reducer.")
  }
  return view
}

function ReleaseView({
  compiled: { view, elapsed },
  publish,
}: {
  compiled: { view: ReturnType<typeof compileRelease>; elapsed: number }
  publish: (state: Data) => void
}) {
  const [initial] = useState(() => view.initialState(releaseData))
  const [state, setState] = useState(initial)
  const [refusals, setRefusals] = useState(0)
  const { metrics } = useMemo(
    () => view.renderWithMetrics(releaseData, state),
    [view, state]
  )

  useEffect(() => {
    publish(initial)
  }, [publish, initial])

  return (
    <>
      <div className="min-w-0 px-4 py-4 sm:px-5">
        <GuestView
          view={view}
          data={releaseData}
          defaultState={initial}
          components={releaseComponents}
          onStateChange={(next, action) => {
            setState(next)
            publish(next)
            if (
              action.type === "tab" &&
              fieldOf(next, "tab") !== action.value
            ) {
              setRefusals((count) => count + 1)
            }
          }}
        />
        <a
          href="#create-agent"
          className="mt-3 inline-block text-xs font-medium text-accent underline-offset-4 hover:underline"
        >
          Drive with <code>createAgent()</code>
        </a>
      </div>
      <Telemetry
        values={{
          Compile: duration(elapsed),
          "Last render fuel": metrics.fuelUsed,
          "Peak VM memory": metrics.peakMemory,
          "Refused transitions": refusals,
        }}
      />
    </>
  )
}

function compileSeats() {
  const view = compileTsxView(seatSource, { catalog: seatCatalog })
  if (!view.initialState) {
    throw new Error("The seat picker requires a guest reducer.")
  }
  return view
}

function SeatPickerDemo() {
  const [view, setView] = useState<ReturnType<typeof compileSeats> | null>(null)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    setView(compileSeats())
  }, [])

  return (
    <DemoFrame
      title="Custom behavior block: 2D seat picker"
      level="Level 2 · @ui-sdk/core"
      description={
        <>
          Built on a host primitive wrapping <code>createGridFocus</code> and{" "}
          <code>createSelection</code>. Move with Arrow keys, Home, or End.
          Focus skips booked seat <code>A2</code> with{" "}
          <strong>zero guest reducer calls</strong>. Press Space, Enter, or
          click to select up to 2 seats. The guest reducer rejects a third seat
          and updates the total.
        </>
      }
      reset={() => setRevision((value) => value + 1)}
      guest={{
        name: "Guest TSX",
        file: "seat-picker.ts0.tsx",
        source: seatSource,
      }}
      host={{
        name: "Host primitive",
        file: "seat-grid-primitive.ts",
        source: seatHost,
      }}
    >
      {view ? (
        <SeatView key={revision} view={view} />
      ) : (
        <p role="status" className="p-4 text-sm text-muted">
          Loading the seat picker…
        </p>
      )}
    </DemoFrame>
  )
}

function SeatView({ view }: { view: ReturnType<typeof compileSeats> }) {
  const [initial] = useState(() => view.initialState(seatData))
  const [state, setState] = useState(initial)
  const [moves, setMoves] = useState(0)
  const [calls, setCalls] = useState(0)
  const [refused, setRefused] = useState(false)
  const focusMoved = useCallback(() => setMoves((count) => count + 1), [])
  const { metrics } = useMemo(
    () => view.renderWithMetrics(seatData, state),
    [view, state]
  )

  return (
    <>
      <div className="px-4 py-4 sm:px-5">
        <SeatFocus.Provider value={focusMoved}>
          <GuestView
            view={view}
            data={seatData}
            defaultState={initial}
            components={seatComponents}
            onStateChange={(next, action) => {
              setCalls((count) => count + 1)
              const refused =
                JSON.stringify(fieldOf(next, "selected")) !==
                JSON.stringify(action.value)
              setRefused(refused)
              if (!refused) {
                setState(next)
              }
            }}
          />
        </SeatFocus.Provider>
        <p role="status" className="mt-2 text-xs text-accent">
          {refused && "Limit reached: guest reducer allows at most 2 seats."}
        </p>
      </div>
      <Telemetry
        values={{
          "Host focus moves (0 guest calls)": moves,
          "Guest reducer calls": calls,
          "Last render fuel": metrics.fuelUsed,
          "Peak VM memory": metrics.peakMemory,
        }}
      />
    </>
  )
}

function releaseSummary(state: Data) {
  const environment = fieldOf(state, "environment")
  const canary = Number(fieldOf(state, "canary"))
  const approved = fieldOf(state, "approved")
  return [
    `Tab: ${fieldOf(state, "tab") === "review" ? "Review" : "Configure"}`,
    `Env: ${environment}`,
    `Canary: ${canary}%`,
    `Approval: ${approved ? "on" : "off"}`,
    `Risk: ${fieldOf(state, "risk")}`,
  ]
}

function LiveAgentRunner() {
  const { agent, release, readRelease } = useContext(PageAgent)!
  const [last, setLast] = useState<{
    steps: AgentStep[]
    outcome: string
  } | null>(null)
  const [snapshot, setSnapshot] = useState<ReturnType<Agent["snapshot"]>>([])
  const [running, setRunning] = useState(false)
  const readSnapshot = useCallback(() => {
    const controls =
      agent
        ?.snapshot()
        .filter(({ label }) => label && configuratorLabels.has(label)) ?? []
    setSnapshot(controls)
  }, [agent])

  useEffect(() => {
    const frame = requestAnimationFrame(readSnapshot)
    return () => cancelAnimationFrame(frame)
  }, [release, readSnapshot])

  async function run(steps: AgentStep[]) {
    if (!agent) {
      return
    }
    setRunning(true)
    try {
      const before = readRelease()
      const result = await agent.act({ steps })
      const committed = readRelease()
      const changed = JSON.stringify(before) !== JSON.stringify(committed)
      let outcome: string
      if (!result.ok) {
        const message = result.error?.message ?? ""
        outcome = message.includes("didn't take")
          ? "Blocked by guest reducer"
          : message
            ? `Step failed: ${message}`
            : "Blocked by guest reducer"
      } else if (!changed) {
        outcome = "No state change"
      } else if (
        steps[0].ref === "Undo" ||
        fieldOf(committed, "tab") === "review"
      ) {
        outcome = "Accepted by guest reducer"
      } else {
        outcome = "Blocked by guest reducer"
      }
      setLast({ steps, outcome })
    } finally {
      setRunning(false)
    }
  }
  const visibleSnapshot = snapshot.map(
    ({ ref, component, label, value, checked, actions, offPage }) => ({
      ref,
      component,
      label,
      value,
      checked,
      actions,
      offPage,
    })
  )

  return (
    <article className="min-w-0 border border-rule bg-face px-4 py-4 sm:px-5">
      <h3 className="text-xl font-medium tracking-tight">
        Live <code>createAgent()</code> bridge
      </h3>
      <p className="mt-2 max-w-[70ch] text-sm leading-relaxed text-muted">
        Inspect the live snapshot of the Release Configurator above and run
        semantic <code>agent.act()</code> steps directly against its{" "}
        <BrandText /> guest reducer.
      </p>
      <div
        aria-label="Live release state"
        role="status"
        className="mt-4 flex flex-wrap gap-x-4 gap-y-1 border border-rule bg-paper p-3 font-mono text-xs"
      >
        {release
          ? releaseSummary(release).map((text) => (
              <span key={text}>{text}</span>
            ))
          : "Waiting for the configurator…"}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {agentActions.map(({ label, steps }) => (
          <button
            key={label}
            type="button"
            disabled={!agent || !release || running}
            className={buttonClass}
            onClick={() => void run(steps)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        <div className="min-w-0">
          <p role="status" className="mb-2 text-sm font-medium text-accent">
            {last?.outcome}
          </p>
          <CodeBlock
            label="Last agent.act() call & outcome"
            source={
              last
                ? JSON.stringify({ steps: last.steps }, null, 2)
                : "Run a step to see the request."
            }
          />
        </div>
        <div className="min-w-0 [&_pre]:max-h-80">
          <CodeBlock
            label="Live agent.snapshot()"
            source={JSON.stringify(visibleSnapshot, null, 2)}
          />
        </div>
      </div>
    </article>
  )
}

export {
  LiveAgentRunner,
  ReleaseConfiguratorDemo,
  SeatPickerDemo,
  UiSdkPageBridge,
}
