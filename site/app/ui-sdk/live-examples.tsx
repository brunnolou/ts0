"use client"

import { Ts0View } from "@ts0/react"
import { compileUiSdkView, createUiSdkCatalog } from "@ts0/ui-sdk"
import type { CompiledUiSdkView } from "@ts0/ui-sdk"
import { createAgent } from "@ui-sdk/react/agent"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"
import { Code } from "pixelarticons/react/Code.js"
import { Refresh } from "pixelarticons/react/Refresh.js"
import { useCallback, useEffect, useRef, useState } from "react"
import { BrandText } from "../brand"
import { Highlight } from "../highlight"
import { GuestSourceEditor, guestDiagnosticColor } from "../guest-source-editor"
import { guestDiagnostic, type GuestDiagnostic } from "../guest-diagnostic"
import { syntaxLines } from "../syntax"
import { priorities, rating, rollout, seats } from "./example-sources"
import { demoHost, parity, strictTest } from "./snippets"
import "./workbench.css"

const examples = {
  rating: {
    title: "Star Rating + Tabs",
    subtitle: "Single-file definePrimitive + catalog",
    file: "rating.ts0.tsx",
    hint: "Click a star or use the arrow keys to rate.",
    source: rating,
    part: "Rating",
    label: "Rating",
    action: "rate",
    accepted: { label: "rate(4)", args: [4] },
    refused: { label: "rate(6)", args: [6] },
  },
  seats: {
    title: "2D Seat Picker",
    subtitle: "createGridFocus + createSelection",
    file: "seats.ts0.tsx",
    hint: "Use arrows to skip A2, then Space to select up to two seats. Repeat an arrow move to see the cached path.",
    source: seats,
    part: "Seats",
    label: "Seats",
    action: "toggle",
    accepted: { label: 'toggle("B1")', args: ["B1"] },
    refused: { label: 'toggle("A2")', args: ["A2"] },
  },
  priorities: {
    title: "Priority Queue",
    subtitle: "createReorder + createRovingFocus",
    file: "priorities.ts0.tsx",
    hint: "Drag a row, or press Space to pick up and drop. Use arrows to move and Escape to cancel. P0 stays pinned.",
    source: priorities,
    part: "Priority",
    label: "Priority",
    action: "move",
    accepted: { label: 'move("P1", 2)', args: ["P1", 2] },
    refused: { label: 'move("P0", 1)', args: ["P0", 1] },
  },
  rollout: {
    title: "Rollout Stepper",
    subtitle: "Guest-defined approval gate",
    file: "rollout.ts0.tsx",
    hint: "Use arrow keys to move focus and Space to select a step. Open Review and approve the rollout before entering Production. Going back to Draft clears approval.",
    source: rollout,
    part: "Rollout",
    label: "Rollout",
    action: "goTo",
    accepted: { label: 'goTo("Review")', args: ["Review"] },
    refused: { label: 'goTo("Production")', args: ["Production"] },
  },
} as const

type ExampleId = keyof typeof examples
type Agent = ReturnType<typeof createAgent>
type ActionResult = Awaited<ReturnType<Agent["act"]>>
const ids = Object.keys(examples) as ExampleId[]
const lines = Object.fromEntries(
  ids.map((id) => [id, syntaxLines(examples[id].source)])
)
const ui = createUiSdkCatalog({
  allow: ["Tabs", "TabsList", "TabsTab", "TabsPanel", "Button"],
})
const hostLines = syntaxLines(demoHost, true)
const strictLines = syntaxLines(strictTest, true)
const limits = { maxFuel: 100_000, maxMemory: 65_536 }
const shell = "mx-[clamp(1.2rem,4vw,5rem)] border-x border-rule"
const control =
  "inline-flex cursor-pointer items-center gap-2 border border-rule bg-paper px-3 py-1.5 text-xs font-medium hover:border-accent disabled:cursor-not-allowed disabled:opacity-60"
const agentCode = "max-h-56 overflow-auto p-3 text-xs leading-relaxed"

function ExampleSession({
  id,
  agent,
  source,
  onSourceChange,
}: {
  id: ExampleId
  agent: Agent | undefined
  source: string
  onSourceChange: (source: string) => void
}) {
  const example = examples[id]
  const [revision, setRevision] = useState(0)
  const [compiled, setCompiled] = useState<CompiledUiSdkView>()
  const [issue, setIssue] = useState<GuestDiagnostic>()
  const [calls, setCalls] = useState<number>()
  const [ratingState, setRatingState] = useState("—")
  const [focusMoves, setFocusMoves] = useState(0)
  const [snapshot, setSnapshot] = useState<ReturnType<Agent["snapshot"]>>([])
  const [result, setResult] = useState<ActionResult>()
  const [busy, setBusy] = useState(false)
  const preview = useRef<HTMLDivElement>(null)
  const inspect = useRef<HTMLDetailsElement>(null)
  const action = useRef<AbortController | null>(null)
  const initialSource = useRef(source)

  useEffect(() => {
    try {
      setCompiled(
        compileUiSdkView(initialSource.current, {
          ui,
          limits,
          moduleName: example.file,
        })
      )
    } catch (error) {
      setIssue(guestDiagnostic(initialSource.current, error))
    }
    return () => action.current?.abort()
  }, [example.file])

  const measure = useCallback(() => {
    setCalls(compiled?.primitives[example.part]?.metrics.calls)
    if (id === "rating") {
      const current = preview.current?.querySelector(
        '[role="radio"][aria-checked="true"]'
      )
      setRatingState(current?.getAttribute("aria-label") ?? "—")
    }
  }, [compiled, example.part, id])

  const readSnapshot = useCallback(() => {
    const current = agent
      ?.snapshot()
      .filter((entry) => entry.label === example.label && !entry.offPage)
    setSnapshot(current ?? [])
    measure()
  }, [agent, example.label, measure])

  useEffect(() => {
    const element = preview.current
    if (!compiled || !element) {
      return
    }
    const observer = new MutationObserver(() => {
      if (inspect.current?.open) {
        readSnapshot()
      } else {
        measure()
      }
    })
    observer.observe(element, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [
        "aria-checked",
        "aria-current",
        "aria-pressed",
        "aria-selected",
        "aria-hidden",
        "hidden",
      ],
    })
    if (inspect.current?.open) {
      readSnapshot()
    } else {
      measure()
    }
    return () => observer.disconnect()
  }, [compiled, measure, readSnapshot])

  async function runAction(args: readonly (string | number)[]) {
    if (!agent || action.current) {
      return
    }
    const current = new AbortController()
    action.current = current
    setBusy(true)
    try {
      const next = await agent.act(
        {
          steps: [
            { ref: example.label, action: example.action, args: [...args] },
          ],
        },
        { signal: current.signal }
      )
      if (!current.signal.aborted) {
        setResult(next)
        if (inspect.current?.open) {
          readSnapshot()
        } else {
          measure()
        }
      }
    } finally {
      if (action.current === current) {
        action.current = null
        setBusy(false)
      }
    }
  }

  function runSource(nextSource: string) {
    let next: CompiledUiSdkView
    try {
      next = compileUiSdkView(nextSource, {
        ui,
        limits,
        moduleName: example.file,
      })
      if (next.view.initialState) {
        next.view.render(undefined, next.view.initialState())
      } else {
        next.view.render()
      }
    } catch (error) {
      setIssue(guestDiagnostic(nextSource, error))
      return false
    }

    action.current?.abort()
    action.current = null
    setBusy(false)
    setCompiled(next)
    setIssue(undefined)
    setCalls(undefined)
    setFocusMoves(0)
    setRatingState("—")
    setResult(undefined)
    setSnapshot([])
    setRevision((value) => value + 1)
    onSourceChange(nextSource)
    return true
  }

  return (
    <>
      <div className={`${shell} border-b border-rule`}>
        {ids.map((value) => (
          <TabsPanel value={value} key={value} className="min-w-0">
            {id === value && (
              <>
                <div className="grid items-stretch lg:grid-cols-[1.03fr_1fr]">
                  <div className="flex min-w-0 flex-col bg-[#1d2027] text-[#eceef4]">
                    <GuestSourceEditor
                      file={example.file}
                      source={source}
                      original={example.source}
                      lines={source === example.source ? lines[id] : undefined}
                      diagnostic={issue}
                      viewportClassName="h-68 sm:h-84"
                      onRun={runSource}
                      header={
                        <>
                          <span className="flex items-center gap-2 font-mono text-xs">
                            <Code aria-hidden="true" className="size-4" />
                            <code>{example.file}</code>
                          </span>
                          <span className="text-xs text-[#c2c7d4]">
                            Guest code
                          </span>
                        </>
                      }
                    />
                    <details className="border-t border-white/15 px-4 py-3 sm:px-6">
                      <summary className="w-fit cursor-pointer text-xs text-[#d3d8e6]">
                        Host code
                      </summary>
                      <pre
                        aria-label="Host source"
                        tabIndex={0}
                        className="host-code mt-3 overflow-x-auto p-3 text-xs leading-5"
                      >
                        <code>
                          <Highlight code={demoHost} lines={hostLines} />
                        </code>
                      </pre>
                    </details>
                  </div>
                  <div className="flex min-w-0 flex-col items-center justify-center gap-3 border-t border-rule bg-[radial-gradient(var(--rule)_0.75px,transparent_0.85px)] bg-size-[12px_12px] px-3 py-6 sm:px-6 lg:border-t-0 lg:border-l">
                    <div className="w-full max-w-sm border border-rule bg-paper">
                      <p className="border-b border-rule bg-face px-4 py-2 text-sm font-medium">
                        {example.title}
                      </p>
                      <div
                        ref={preview}
                        data-ui-sdk-preview={id}
                        aria-label="Guest preview"
                        className="ui-sdk-preview min-h-36 p-4 sm:p-5"
                        onFocusCapture={(event) => {
                          if (
                            id === "seats" &&
                            event.target.matches('[role="gridcell"]') &&
                            event.relatedTarget instanceof HTMLElement &&
                            event.relatedTarget.matches('[role="gridcell"]') &&
                            preview.current?.contains(event.relatedTarget)
                          ) {
                            requestAnimationFrame(() => {
                              measure()
                              setFocusMoves((count) => count + 1)
                            })
                          }
                        }}
                      >
                        {compiled ? (
                          <Ts0View
                            key={revision}
                            {...compiled}
                            onError={(error) =>
                              setIssue(guestDiagnostic(source, error))
                            }
                          />
                        ) : !issue ? (
                          <p className="text-sm text-muted">
                            Starting preview…
                          </p>
                        ) : null}
                      </div>
                      <div className="relative border-t border-rule px-4 py-2.5 text-xs leading-relaxed text-muted">
                        <p className={issue ? "invisible" : undefined}>
                          {example.hint}
                        </p>
                        {issue && (
                          <p
                            role="alert"
                            className={`absolute inset-0 overflow-auto px-4 py-2.5 ${guestDiagnosticColor}`}
                          >
                            <BrandText>{issue.message}</BrandText>
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule bg-face px-4 py-3 sm:px-6">
                  <dl
                    aria-label="Runtime metrics"
                    className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted"
                  >
                    {id === "seats" && (
                      <Metric label="Host focus moves" value={focusMoves} />
                    )}
                    <Metric label="Guest VM calls" value={calls ?? "—"} />
                    {id === "rating" && (
                      <Metric label="Rating" value={ratingState} />
                    )}
                  </dl>
                  <button
                    type="button"
                    className={control}
                    onClick={() => runSource(source)}
                  >
                    <Refresh aria-hidden="true" className="size-3.5" /> Reset
                  </button>
                </div>
              </>
            )}
          </TabsPanel>
        ))}
      </div>
      <section
        id="agent"
        aria-labelledby="agent-title"
        className={`${shell} scroll-mt-4 px-[clamp(1rem,3vw,3.8rem)] py-9 md:py-12`}
      >
        <h2
          id="agent-title"
          className="text-[clamp(2rem,4.2vw,4.2rem)] leading-none tracking-[-.04em]"
        >
          Agent operability &amp; testing
        </h2>
        <p className="mt-4 max-w-[65ch] text-sm leading-relaxed text-muted">
          <code>createAgent()</code> discovers the mounted primitive and calls
          its actions. The active example applies the same checks to agent
          requests and browser input.
        </p>
        <div className="mt-5 border border-rule bg-face">
          <div className="flex flex-wrap items-center gap-2 px-4 py-3">
            <span className="mr-1 text-sm font-medium">{example.title}</span>
            {[example.accepted, example.refused].map(({ label, args }) => (
              <button
                key={label}
                type="button"
                className={control}
                disabled={!agent || !compiled || busy || Boolean(issue)}
                onClick={() => void runAction(args)}
              >
                <code>{label}</code>
              </button>
            ))}
            <output
              aria-label="Agent action result"
              className="min-w-0 break-words text-xs text-muted"
            >
              {result ? (
                <>
                  <code className={result.ok ? "text-accent" : "text-ink"}>
                    ok: {String(result.ok)}
                  </code>
                  {result.error && (
                    <>
                      {" "}
                      · <BrandText>{result.error.message}</BrandText>
                    </>
                  )}
                </>
              ) : null}
            </output>
          </div>
          <details
            ref={inspect}
            onToggle={(event) => {
              if (event.currentTarget.open) {
                readSnapshot()
              }
            }}
            className="border-t border-rule px-4 py-3"
          >
            <summary className="w-fit cursor-pointer text-sm font-medium">
              Inspect snapshot
            </summary>
            <pre
              className={`${agentCode} mt-3 bg-[#1d2027] text-[#eceef4]`}
              aria-label="Agent snapshot"
              tabIndex={0}
            >
              <code>{JSON.stringify(snapshot, null, 2)}</code>
            </pre>
          </details>
        </div>
        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <details className="min-w-0 border border-rule bg-face p-4">
            <summary className="cursor-pointer text-sm font-medium">
              Testing under <code>__UI_SDK_STRICT__</code>
            </summary>
            <p className="mt-3 text-sm text-muted">
              Load this file through Vitest’s <code>setupFiles</code> to turn
              development warnings into test failures. Test keyboard paths and
              agent refusals against the mounted view.
            </p>
            <div className="mt-3 bg-[#1d2027]">
              <pre className={`${agentCode} host-code`} tabIndex={0}>
                <code>
                  <Highlight code={strictTest} lines={strictLines} />
                </code>
              </pre>
            </div>
          </details>
          <details className="min-w-0 border border-rule bg-face p-4">
            <summary className="cursor-pointer text-sm font-medium">
              Automated CI parity
            </summary>
            <p className="mt-3 text-sm text-muted">
              CI checks component and behavior coverage against the installed
              upstream packages and fails if the generated catalog drifts.
            </p>
            <pre
              className={`${agentCode} mt-3 bg-[#1d2027] text-[#eceef4]`}
              tabIndex={0}
            >
              <code>{parity}</code>
            </pre>
          </details>
        </div>
      </section>
    </>
  )
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <dt>{label}</dt>
      <dd className="font-mono text-ink tabular-nums">{value}</dd>
    </div>
  )
}

function LiveExamples() {
  const [active, setActive] = useState<ExampleId>("rating")
  const [sources, setSources] = useState<Partial<Record<ExampleId, string>>>({})
  const [agent, setAgent] = useState<Agent>()

  useEffect(() => {
    setAgent(createAgent())
  }, [])

  return (
    <Tabs
      value={active}
      onValueChange={(value) => {
        if (typeof value === "string" && Object.hasOwn(examples, value)) {
          setActive(value as ExampleId)
        }
      }}
    >
      <div
        id="examples"
        className={`${shell} scroll-mt-4 px-[clamp(1rem,3vw,3.8rem)] pt-9 pb-5 md:pt-12`}
      >
        <h2 className="text-[clamp(2rem,4.2vw,4.2rem)] leading-none tracking-[-.04em]">
          Run guest-defined UI behaviors in <BrandText />
        </h2>
      </div>
      <TabsList
        aria-label="Live examples"
        className={`${shell} grid border-y bg-face sm:grid-cols-2 lg:grid-cols-4`}
      >
        {ids.map((id) => (
          <TabsTab
            key={id}
            value={id}
            className="group mb-0 flex h-auto min-w-0 cursor-pointer flex-col items-start gap-0 border-b border-rule px-4 py-3 text-left last:border-b-0 hover:bg-paper focus-visible:relative focus-visible:z-10 data-selected:bg-paper sm:odd:border-r sm:nth-last-2:border-b-0 lg:border-r lg:border-b-0 lg:last:border-r-0"
          >
            <span className="block text-sm font-medium group-data-selected:text-accent">
              {examples[id].title}
            </span>
            <span className="mt-1 block font-mono text-xs text-muted">
              {examples[id].subtitle}
            </span>
          </TabsTab>
        ))}
      </TabsList>
      <ExampleSession
        key={active}
        id={active}
        agent={agent}
        source={sources[active] ?? examples[active].source}
        onSourceChange={(source) =>
          setSources((previous) => ({ ...previous, [active]: source }))
        }
      />
    </Tabs>
  )
}

export { LiveExamples }
