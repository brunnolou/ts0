"use client"

import { BrandText } from "./brand"
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from "react"
import type { LabExample } from "./examples"
import { RestartButton } from "./controls"
import { Highlight } from "./highlight"
import { guestDiagnostic, type GuestDiagnostic } from "./guest-diagnostic"
import { GuestSourceEditor, guestDiagnosticColor } from "./guest-source-editor"
import { Code } from "pixelarticons/react/Code.js"

function delay(ms: number, signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const cancel = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", cancel)
      resolve()
    }, ms)
    signal.addEventListener("abort", cancel, { once: true })
  })
}

// Model-sized pieces without a tokenizer: words, numbers, whitespace runs and
// single punctuation marks. Joined, they are the source again.
function tokenize(source: string): string[] {
  return source.match(/\s+|[A-Za-z_$][\w$]*|\d+|[^\s\w]/g) ?? []
}

function withCompletion<T>(work: () => T, finish: () => void): T {
  let result: T
  try {
    result = work()
  } catch (error) {
    finish()
    throw error
  }
  if (result instanceof Promise) {
    return result.finally(finish) as T
  }
  finish()
  return result
}

// Measure each operation against a clock that pauses during host work.
function stopwatch(publish: (label: string, ms: number) => void) {
  let paused = 0
  let pauseStarted = 0
  let hostDepth = 0
  function now() {
    return (hostDepth > 0 ? pauseStarted : performance.now()) - paused
  }
  function host<T>(work: () => T): T {
    hostDepth++
    if (hostDepth === 1) {
      pauseStarted = performance.now()
    }
    return withCompletion(work, () => {
      hostDepth--
      if (hostDepth === 0) {
        paused += performance.now() - pauseStarted
      }
    })
  }
  function ts0<T>(label: string, work: () => T): T {
    const started = now()
    return withCompletion(work, () => publish(label, now() - started))
  }
  async function* timedEvents<T>(
    events: AsyncGenerator<T>,
    label: (event: T) => string | undefined
  ): AsyncGenerator<T> {
    try {
      for (;;) {
        const started = now()
        const next = await events.next()
        const ms = now() - started
        if (next.done) {
          return
        }
        const name = label(next.value)
        if (name !== undefined) {
          publish(name, ms)
        }
        yield next.value
      }
    } finally {
      await events.return(undefined)
    }
  }
  return { ts0, host, timedEvents }
}

const duration = (ms: number) =>
  ms < 0.1 ? "< 0.1 ms" : `${ms < 10 ? ms.toFixed(1) : Math.round(ms)} ms`

type Run = {
  source: string
  fromEditor: boolean
  signal: AbortSignal
  line: (line: number) => void
  reportIssue: (error?: unknown) => void
  // With a rate in tokens per second, the source arrives token by token.
  // Waiting for a chunk is host time.
  chunks: (rate?: () => number) => AsyncGenerator<string>
} & ReturnType<typeof stopwatch>
const panel = "w-full min-w-0 border border-ink/60 bg-paper text-ink"
const panelHeading =
  "border-b border-rule px-4 py-3 text-sm font-semibold tracking-tight"
const control =
  "inline-flex min-h-9 cursor-pointer items-center justify-center gap-2 border border-ink/60 bg-paper px-3 text-xs font-medium text-ink hover:border-accent hover:text-accent disabled:cursor-default disabled:opacity-45"

function Stage({
  example,
  run,
  reset,
  settled,
  footer,
  children,
}: {
  example: LabExample
  run: (ctx: Run) => Promise<void>
  reset?: (fromEditor: boolean) => void
  // The source offset the latest frame compiled through. A stage with it
  // follows the arriving tail and dims the part no frame has compiled yet.
  settled?: number
  // Page controls and readouts for the example, kept out of the canvas so
  // they never read as part of the guest's output.
  footer?: ReactNode
  children: ReactNode
}) {
  const stage = useRef<HTMLDivElement>(null)
  const [source, setSource] = useState(example.source)
  const [replay, setReplay] = useState<{ fromEditor: boolean } | null>(null)
  const [promptLength, setPromptLength] = useState(0)
  const [text, setText] = useState<string | null>(null)
  const [current, line] = useState(0)
  const [issue, setIssue] = useState<GuestDiagnostic>()
  const [timings, setTimings] = useState<Record<string, number>>({})
  const durable = example.id === "durable"
  const streaming = example.id === "react" || example.id === "view"
  const edited = source !== example.source
  const play = useEffectEvent(async (signal: AbortSignal) => {
    const fromEditor = replay?.fromEditor ?? false
    const instant =
      fromEditor ||
      edited ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    reset?.(fromEditor)
    setPromptLength(instant ? example.prompt.length : 0)
    setText(streaming && !instant ? "" : source)
    line(0)
    setIssue(undefined)
    setTimings({})
    const timing = stopwatch((label, ms) => {
      if (!signal.aborted) {
        setTimings((prior) => ({ ...prior, [label]: ms }))
      }
    })
    function reportIssue(error?: unknown) {
      if (!signal.aborted) {
        setIssue(
          error === undefined ? undefined : guestDiagnostic(source, error)
        )
      }
    }
    async function* chunks(rate?: () => number) {
      const source = model(rate)
      try {
        for (;;) {
          const next = await timing.host(() => source.next())
          if (next.done) {
            return
          }
          yield next.value
        }
      } finally {
        await source.return()
      }
    }
    async function* model(rate?: () => number) {
      const input = source + "\n"
      if (rate && !instant) {
        const tokens = tokenize(input)
        let typed = ""
        let sent = 0
        let owed = 0
        let last = performance.now()
        while (sent < tokens.length) {
          const now = performance.now()
          // Tokens fall due with time, so a slow consumer receives a burst.
          owed += ((now - last) / 1000) * rate()
          last = now
          for (; owed >= 1 && sent < tokens.length; owed--) {
            signal.throwIfAborted()
            const token = tokens[sent++]
            typed += token
            setText(typed)
            yield token
          }
          if (sent < tokens.length) {
            await delay(((1 - owed) * 1000) / rate(), signal)
          }
        }
        return
      }
      const size = instant ? input.length : 4
      for (let at = 0; at < input.length; at += size) {
        signal.throwIfAborted()
        setText(input.slice(0, at + size))
        yield input.slice(at, at + size)
        if (at + size < input.length) {
          await delay(40, signal)
        }
      }
    }
    try {
      if (!instant) {
        for (let end = 1; end <= example.prompt.length; end++) {
          signal.throwIfAborted()
          setPromptLength(end)
          if (end < example.prompt.length) {
            await delay(22, signal)
          }
        }
      }
      signal.throwIfAborted()
      await run({
        source,
        fromEditor,
        signal,
        line: (at) => {
          if (!signal.aborted) {
            line(at)
          }
        },
        reportIssue,
        chunks,
        ...timing,
      })
      signal.throwIfAborted()
      line(0)
    } catch (error) {
      if (!signal.aborted) {
        reportIssue(error)
        line(0)
      }
    }
  })
  useEffect(() => {
    const active = new AbortController()
    // Start each example once when reached. An explicit replay starts immediately.
    if (replay || !stage.current || !("IntersectionObserver" in window)) {
      void play(active.signal)
      return () => active.abort()
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !active.signal.aborted) {
          observer.disconnect()
          void play(active.signal)
        }
      },
      { rootMargin: "0px 0px -96px" }
    )
    observer.observe(stage.current)
    return () => {
      observer.disconnect()
      active.abort()
    }
  }, [replay])
  let lineEnd = -1
  const rows = source.split("\n")
  const settledLines = rows.map((row) => {
    lineEnd += row.length + 1
    return settled !== undefined && lineEnd <= settled
  })
  const settledCount = settledLines.lastIndexOf(true) + 1
  const measurements = Object.entries(timings)
  const hideDuringTyping =
    "[@media(scripting:enabled)_and_(prefers-reduced-motion:no-preference)]:invisible"
  return (
    <div ref={stage}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule bg-face px-4 py-3 sm:px-6">
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-4 gap-y-1">
          <span className="text-sm font-semibold">Prompt</span>
          <p className="text-[15px] text-muted">
            <span className="sr-only">{example.prompt}</span>
            <span aria-hidden="true">
              {example.prompt.slice(0, promptLength)}
              <span className={hideDuringTyping}>
                {example.prompt.slice(promptLength)}
              </span>
            </span>
          </p>
        </div>{" "}
        <RestartButton
          label="Restart example"
          onClick={() => setReplay({ fromEditor: false })}
        />
      </div>
      <div className="grid items-stretch @min-[46rem]/example:grid-cols-[1.03fr_1fr]">
        <div className="flex min-w-0 flex-col bg-[#1d2027] text-[#eceef4]">
          <GuestSourceEditor
            file={example.file}
            source={source}
            original={example.source}
            lines={edited ? undefined : example.sourceLines}
            markdown={example.id === "react"}
            activeLine={current}
            diagnostic={issue}
            stream={
              streaming
                ? {
                    text: text ?? source,
                    hidden: text === null,
                    compiledThrough:
                      settled === undefined || replay?.fromEditor
                        ? undefined
                        : settledCount,
                  }
                : undefined
            }
            viewportClassName={
              example.id === "ui-sdk"
                ? "max-h-80"
                : settled !== undefined
                  ? "max-h-[28rem] @min-[46rem]/example:max-h-[38rem]"
                  : undefined
            }
            onRun={(next) => {
              setSource(next)
              setText(next)
              line(0)
              setReplay({ fromEditor: true })
            }}
            header={
              <>
                <span className="flex items-center gap-2 font-mono text-xs">
                  <Code aria-hidden="true" className="size-4" />
                  <code>{example.file}</code>
                </span>
                <span className="grid text-xs text-[#c2c7d4]">
                  {settled === undefined ? (
                    <>
                      {example.side}
                      {durable ? " · Pilot" : ""}
                    </>
                  ) : (
                    <>
                      <span
                        aria-hidden="true"
                        className="invisible col-start-1 row-start-1"
                      >
                        Compiled through line {rows.length}
                      </span>
                      <span className="col-start-1 row-start-1 tabular-nums">
                        {settledCount
                          ? `Compiled through line ${settledCount}`
                          : "Nothing compiled yet"}
                      </span>
                    </>
                  )}
                </span>
              </>
            }
          />
          {"host" in example ? (
            <details className="border-t border-white/15 px-4 py-3 sm:px-6">
              <summary className="w-fit cursor-pointer text-xs text-[#d3d8e6]">
                Host code
              </summary>
              {example.id === "await" ? (
                <p className="mt-3 text-sm text-[#d3d8e6]">
                  The host names the module “app:shipping” and supplies its mock
                  getQuote effect in the browser.
                </p>
              ) : null}
              <pre className="host-code mt-3 overflow-x-auto p-3 text-[12px] leading-5">
                <code>
                  <Highlight code={example.host} lines={example.hostLines} />
                </code>
              </pre>
            </details>
          ) : null}
        </div>
        <div className="flex min-w-0 flex-col items-center justify-center gap-3 border-t border-rule bg-[radial-gradient(var(--rule)_0.75px,transparent_0.85px)] bg-size-[12px_12px] px-3 py-6 sm:px-6 @min-[46rem]/example:border-t-0 @min-[46rem]/example:border-l">
          {children}
        </div>
      </div>
      <div className="grid min-w-0 gap-3 border-t border-rule bg-face px-4 py-3 sm:px-6">
        {footer}
        <div className="relative min-w-0">
          <div
            className={`flex items-baseline gap-x-4 gap-y-1 text-xs text-muted ${footer ? "min-h-8 overflow-x-auto whitespace-nowrap" : "flex-wrap"} ${issue ? "invisible" : ""}`}
            title="Browser time per operation. The clock pauses during mock model and host work."
          >
            <span className="font-medium text-ink">
              <BrandText>ts0 timings</BrandText>
            </span>
            {measurements.length ? (
              <dl
                aria-label="Operation timings"
                className={`flex gap-x-4 gap-y-1 ${footer ? "" : "flex-wrap"}`}
              >
                {measurements.map(([label, ms]) => (
                  <div key={label} className="flex items-baseline gap-1.5">
                    <dt>{label}</dt>
                    <dd className="font-mono tabular-nums text-ink">
                      {duration(ms)}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <span>–</span>
            )}
          </div>
          {issue && (
            <p
              role="alert"
              tabIndex={0}
              className={`absolute inset-0 overflow-auto text-xs ${guestDiagnosticColor}`}
            >
              <BrandText>{issue.message}</BrandText>
            </p>
          )}
        </div>
      </div>
      {durable || example.id === "await" ? (
        <p className="border-t border-rule px-4 py-3 text-xs leading-relaxed text-muted sm:px-6">
          {durable ? (
            <>
              The page supplies the mock <code>app:release</code> effects. This
              workflow adapts the{" "}
              <a
                className="underline underline-offset-2"
                href="https://workflow-sdk.dev/docs/foundations/hooks"
              >
                human approval hook
              </a>{" "}
              to <BrandText />.
            </>
          ) : (
            <>
              The page supplies the mock <code>app:shipping</code> carrier.
            </>
          )}
        </p>
      ) : null}
    </div>
  )
}
export { Stage, delay, duration, tokenize, panel, panelHeading, control }
export type { Run }
