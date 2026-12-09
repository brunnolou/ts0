"use client"

import { useLayoutEffect, useRef, useState, type ReactNode } from "react"
import type { CatalogRegistry } from "@ts0/react"
import type { LabExample } from "./examples"
import { duration, panel, Stage, tokenize, type Run } from "./lab-stage"

const speeds = [30, 60, 200] as const
const data = {
  title: "Weekly store report",
  week: "Dec 1 – 7",
  revenue: 48210,
  lastRevenue: 42900,
  orders: 1284,
  lastOrders: 1190,
  conversion: 3.4,
  lastConversion: 3.1,
  products: [
    { name: "Trail running shoes", sold: 312, stock: 48 },
    { name: "Merino base layer", sold: 268, stock: 14 },
    { name: "Insulated bottle", sold: 221, stock: 9 },
    { name: "Rain shell", sold: 174, stock: 63 },
  ],
  channels: [
    { name: "Organic search", share: 38 },
    { name: "Email", share: 27 },
    { name: "Paid social", share: 21 },
    { name: "Direct", share: 14 },
  ],
}

const registry = {
  Report: ({
    title,
    period,
    children,
  }: {
    title: string
    period: string
    children?: ReactNode
  }) => (
    <section className={`${panel} @container/report`}>
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-rule px-4 py-3">
        <h5 className="text-sm font-semibold tracking-tight">{title}</h5>
        <span className="text-xs text-muted">{period}</span>
      </header>
      <div className="grid grid-rows-[minmax(var(--highlights),auto)_repeat(2,minmax(10.5rem,auto))_minmax(var(--notes),auto)] gap-5 p-4 [--highlights:8rem] [--notes:10rem] @min-[24rem]/report:[--highlights:6.5rem] @min-[30rem]/report:[--notes:6.25rem]">
        {children}
      </div>
    </section>
  ),
  Row: ({ children }: { children?: ReactNode }) => (
    <div className="grid grid-cols-3 gap-2">{children}</div>
  ),
  Stat: ({
    label,
    value,
    change,
  }: {
    label: string
    value: string
    change: string
  }) => (
    <div className="min-w-0 border border-rule p-1.5 @min-[24rem]/report:p-2.5">
      <p className="text-xs wrap-anywhere text-muted">{label}</p>
      <p className="mt-1 font-mono text-xs font-medium whitespace-nowrap @min-[24rem]/report:text-lg">
        {value}
      </p>
      <p
        className={`text-xs ${change.startsWith("-") ? "text-muted" : "text-accent"}`}
      >
        {change} vs last week
      </p>
    </div>
  ),
  Section: ({ title, children }: { title: string; children?: ReactNode }) => (
    <div>
      <h6 className="text-xs text-muted">{title}</h6>
      <div className="mt-2 grid gap-2">{children}</div>
    </div>
  ),
  Meter: ({
    label,
    value,
    max,
    unit = "",
  }: {
    label: string
    value: number
    max: number
    unit?: string
  }) => (
    <div className="text-sm">
      <p className="flex justify-between gap-3">
        <span className="truncate">{label}</span>
        <span className="font-mono text-xs">
          {value}
          {unit}
        </span>
      </p>
      <svg
        aria-hidden="true"
        viewBox="0 0 100 4"
        preserveAspectRatio="none"
        className="mt-1 h-1.5 w-full"
      >
        <rect width="100" height="4" className="fill-rule" />
        <rect width={(100 * value) / max} height="4" className="fill-accent" />
      </svg>
    </div>
  ),
  Note: ({
    tone,
    children,
  }: {
    tone: "good" | "warn"
    children?: ReactNode
  }) => (
    <p className="flex items-baseline gap-2 text-sm">
      <span
        aria-hidden="true"
        className={`size-2 shrink-0 ${tone === "good" ? "bg-accent" : "border border-ink"}`}
      />
      {children}
    </p>
  ),
  Skeleton: () => (
    <div
      aria-hidden="true"
      data-pending
      className="bg-rule motion-safe:animate-pulse"
    />
  ),
}

type Stats = {
  tokens: number
  rate: number
  frames: number
  reactMs: number | null
  done: boolean
}
const idle: Stats = {
  tokens: 0,
  rate: 0,
  frames: 0,
  reactMs: null,
  done: false,
}
function ViewStreamDemo({ example }: { example: LabExample }) {
  const [total, setTotal] = useState(
    () => tokenize(example.source + "\n").length
  )
  const [speed, setSpeed] = useState<number>(200)
  const rate = useRef(speed)
  const [preview, setPreview] = useState<ReactNode>(null)
  const [settled, setSettled] = useState(example.source.length)
  const [stats, setStats] = useState(idle)
  const live = useRef({
    ...idle,
    times: [] as number[],
    committing: null as number | null,
  })

  // React has committed the frame once its layout effects run.
  useLayoutEffect(() => {
    const counts = live.current
    if (counts.committing !== null) {
      const { frames } = counts
      const reactMs = performance.now() - counts.committing
      counts.reactMs = reactMs
      counts.committing = null
      setStats((prior) => ({ ...prior, frames, reactMs }))
    }
  }, [preview])

  async function run({
    source,
    fromEditor,
    signal,
    chunks,
    host,
    timedEvents,
  }: Run) {
    setTotal(tokenize(source + "\n").length)
    const [{ defineCatalog, prop, renderTree, streamTsxView }, sourceTools] =
      await Promise.all([import("@ts0/react"), import("@ts0/core/source")])
    signal.throwIfAborted()
    const catalog = defineCatalog({
      components: {
        Report: {
          props: { title: prop.string(), period: prop.string() },
          children: true,
        },
        Row: { children: true },
        Stat: {
          props: {
            label: prop.string(),
            value: prop.string(),
            change: prop.string(),
          },
        },
        Section: { props: { title: prop.string() }, children: true },
        Meter: {
          props: {
            label: prop.string(),
            value: prop.number(),
            max: prop.number(),
            unit: prop.optional(prop.string()),
          },
        },
        Note: { props: { tone: prop.enum(["good", "warn"]) }, children: true },
        Skeleton: {},
      },
    })
    const components = registry satisfies CatalogRegistry<typeof catalog>
    const counts: typeof live.current = (live.current = {
      ...idle,
      times: [] as number[],
      committing: null,
    })
    let written = ""
    const publish = () => {
      const now = performance.now()
      const recent = counts.times.filter((at) => now - at < 1000)
      counts.times = recent
      setStats({ ...counts, rate: counts.done ? 0 : recent.length })
    }
    async function* tokens() {
      for await (const token of chunks(() => rate.current)) {
        host(() => {
          written += token
          // Reduced motion delivers the whole source as one chunk.
          counts.tokens += tokenize(token).length
          counts.times.push(performance.now())
        })
        yield token
      }
    }
    const timer = setInterval(publish, 250)
    try {
      const events = streamTsxView(tokens(), {
        catalog,
        data,
        pending: "Skeleton",
        signal,
      })
      for await (const event of timedEvents(events, (event) => {
        if (event.type === "frame" || event.type === "frame-error") {
          counts.frames++
          return `Frame ${counts.frames}${event.type === "frame-error" ? " (failed)" : ""}`
        }
        return event.type === "view" ? "Final view" : "Stream failed"
      })) {
        signal.throwIfAborted()
        if (event.type === "error") {
          throw new Error(event.error.message)
        }
        if (event.type === "view" || (event.type === "frame" && !fromEditor)) {
          const offset =
            event.type === "view"
              ? source.length
              : sourceTools.declarationPrefixLength(written, { jsx: true })
          counts.committing = performance.now()
          setPreview(renderTree(event.tree, components))
          setSettled(offset)
        }
      }
      counts.done = !signal.aborted
    } finally {
      clearInterval(timer)
      if (!signal.aborted) {
        publish()
      }
    }
  }

  return (
    <Stage
      example={example}
      run={run}
      settled={settled}
      reset={(fromEditor) => {
        live.current.committing = null
        if (!fromEditor) {
          setPreview(null)
          setSettled(0)
          setStats(idle)
        }
      }}
      footer={
        <>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="text-sm font-semibold">Mock model speed</span>
              <div
                role="group"
                aria-label="Model speed in tokens per second"
                className="flex items-center"
              >
                {speeds.map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={speed === value}
                    className="-ml-px inline-flex min-h-9 min-w-11 cursor-pointer items-center justify-center border border-rule bg-paper px-3 text-xs font-medium text-ink first:ml-0 hover:border-accent hover:text-accent aria-pressed:z-10 aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-paper"
                    onClick={() => {
                      rate.current = value
                      setSpeed(value)
                    }}
                  >
                    {value}
                    <span className="sr-only"> tokens per second</span>
                  </button>
                ))}
                <span aria-hidden="true" className="ml-2 text-xs text-muted">
                  tok/s
                </span>
              </div>
            </div>
            <dl
              aria-label="Stream progress"
              className="flex flex-wrap gap-x-5 gap-y-1 text-xs whitespace-nowrap"
            >
              {[
                ["Rate", stats.done ? "Done" : `${stats.rate} tok/s`, 9],
                [
                  "Tokens",
                  `${stats.tokens} / ${total}`,
                  String(total).length * 2 + 3,
                ],
                [
                  "Frames",
                  stats.done ? `${stats.frames} + final` : stats.frames,
                  9,
                ],
                [
                  "Last React update",
                  stats.reactMs === null ? "–" : duration(stats.reactMs),
                  8,
                ],
              ].map(([term, detail, width]) => (
                <div key={term} className="flex gap-1.5">
                  <dt className="text-muted">{term}</dt>
                  <dd
                    className="font-mono tabular-nums"
                    style={{ minWidth: `${width}ch` }}
                  >
                    {detail}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-muted">
            Frame timings include source processing, compilation, and
            evaluation. React timing runs from element creation to the latest
            commit.
          </p>
        </>
      }
    >
      <span role="status" className="sr-only">
        {stats.done ? "Report complete" : ""}
      </span>
      <div
        role="group"
        aria-label="Live preview"
        aria-busy={(stats.tokens > 0 && !stats.done) || undefined}
        className="w-full"
      >
        {preview ?? (
          <div className="grid">
            <div
              className="invisible col-start-1 row-start-1"
              aria-hidden="true"
            >
              <registry.Report title={data.title} period={data.week} />
            </div>
            <p className="col-start-1 row-start-1 border border-dashed border-rule bg-paper px-4 py-8 text-center text-sm text-muted">
              The first frame appears when the view is written.
            </p>
          </div>
        )}
      </div>
    </Stage>
  )
}

export { ViewStreamDemo }
