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
import { Highlight, HighlightLine } from "./highlight"
import { Icon } from "./icons"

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

// ts0 time is the time spent inside ts0() and outside host(). The work may
// return a promise, so a guest awaiting a host effect stops the clock.
function stopwatch(publish: (ms: number) => void) {
  let spent = 0
  let since = 0
  const depth = { ts0: 0, host: 0 }
  function step(kind: keyof typeof depth, by: 1 | -1) {
    const before = depth.ts0 > 0 && depth.host === 0
    depth[kind] += by
    const after = depth.ts0 > 0 && depth.host === 0
    if (after && !before) {
      since = performance.now()
    } else if (before && !after) {
      spent += performance.now() - since
      publish(spent)
    }
  }
  function within<T>(kind: keyof typeof depth, work: () => T): T {
    step(kind, 1)
    let result: T
    try {
      result = work()
    } catch (error) {
      step(kind, -1)
      throw error
    }
    if (result instanceof Promise) {
      return result.finally(() => step(kind, -1)) as T
    }
    step(kind, -1)
    return result
  }
  return {
    ts0: <T,>(work: () => T) => within("ts0", work),
    host: <T,>(work: () => T) => within("host", work),
  }
}

const duration = (ms: number) =>
  ms < 0.1 ? "< 0.1 ms" : `${ms < 10 ? ms.toFixed(1) : Math.round(ms)} ms`

type Run = {
  signal: AbortSignal
  line: (line: number) => void
  // With a rate in tokens per second, the source arrives token by token.
  // Waiting for a chunk is host time.
  chunks: (rate?: () => number) => AsyncGenerator<string>
  // Counts the work as ts0 time, except any host() work inside it.
  ts0: <T>(work: () => T) => T
  // Leaves the work out of the ts0 time: a host effect, a mock delay.
  host: <T>(work: () => T) => T
}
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
  reset?: () => void
  // The source offset the latest frame compiled through. A stage with it
  // follows the arriving tail and dims the part no frame has compiled yet.
  settled?: number
  // Page controls and readouts for the example, kept out of the canvas so
  // they never read as part of the guest's output.
  footer?: ReactNode
  children: ReactNode
}) {
  const stage = useRef<HTMLDivElement>(null)
  const code = useRef<HTMLDivElement>(null)
  const [replay, setReplay] = useState(0)
  const [promptLength, setPromptLength] = useState(0)
  const [text, setText] = useState<string | null>(null)
  const [current, line] = useState(0)
  const [issue, setIssue] = useState("")
  const [spent, setSpent] = useState<number | null>(null)
  const durable = example.id === "durable"
  const play = useEffectEvent(async (signal: AbortSignal) => {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches
    const streaming = example.id === "react" || example.id === "view"
    reset?.()
    setPromptLength(reduced ? example.prompt.length : 0)
    setText(durable || reduced ? example.source : "")
    line(0)
    setIssue("")
    setSpent(null)
    const { ts0, host } = stopwatch((ms) => {
      if (!signal.aborted) {
        setSpent(ms)
      }
    })
    async function* chunks(rate?: () => number) {
      const source = model(rate)
      try {
        for (;;) {
          const next = await host(() => source.next())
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
      const source = example.source + "\n"
      if (rate && !reduced) {
        const tokens = tokenize(source)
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
      const size = reduced ? source.length : streaming ? 4 : 8
      for (let at = 0; at < source.length; at += size) {
        signal.throwIfAborted()
        setText(source.slice(0, at + size))
        yield source.slice(at, at + size)
        if (at + size < source.length) {
          await delay(streaming ? 40 : 24, signal)
        }
      }
    }
    try {
      if (!reduced) {
        for (let end = 1; end <= example.prompt.length; end++) {
          signal.throwIfAborted()
          setPromptLength(end)
          if (end < example.prompt.length) {
            await delay(22, signal)
          }
        }
      }
      if (!durable && !streaming) {
        for await (const _chunk of chunks()) {
          /* The editor receives each chunk. */
        }
      }
      signal.throwIfAborted()
      await run({ signal, line, chunks, ts0, host })
      signal.throwIfAborted()
      line(0)
    } catch (error) {
      if (!signal.aborted) {
        setIssue(error instanceof Error ? error.message : String(error))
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
  useEffect(() => {
    const box = code.current
    if (settled === undefined || !box || text === null) {
      return
    }
    if (text.length >= example.source.length) {
      return
    }
    const row = box.children[text.split("\n").length - 1] as HTMLElement
    const bottom = row.offsetTop + 2 * row.offsetHeight
    if (bottom > box.scrollTop + box.clientHeight) {
      box.scrollTop = bottom - box.clientHeight
    } else if (row.offsetTop < box.scrollTop) {
      box.scrollTop = row.offsetTop
    }
  }, [text, settled, example.source.length])

  const visibleLines = (text ?? example.source).split("\n")
  let lineEnd = -1
  const settledLines = example.source.split("\n").map((source) => {
    lineEnd += source.length + 1
    return settled !== undefined && lineEnd <= settled
  })
  const settledCount = settledLines.lastIndexOf(true) + 1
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
          onClick={() => setReplay((n) => n + 1)}
        />
      </div>
      <div className="grid items-stretch @min-[52rem]/example:grid-cols-[1.03fr_1fr]">
        <div className="flex min-w-0 flex-col bg-[#1d2027] text-[#eceef4]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/15 px-4 py-3 sm:px-6">
            <span className="flex items-center gap-2 font-mono text-xs">
              <Icon name="code" />
              <code>{example.file}</code>
            </span>
            <span className="text-xs text-[#c2c7d4]">
              {settled === undefined
                ? example.side
                : settledCount
                  ? `Compiled through line ${settledCount}`
                  : "Nothing compiled yet"}
              {durable ? " · Pilot" : ""}
            </span>
          </div>
          <div
            ref={code}
            className={`min-w-0 flex-1 overflow-x-auto py-4 font-mono text-[12px] leading-6 sm:text-[13px] ${settled === undefined ? "" : "relative max-h-[28rem] overflow-y-auto @min-[52rem]/example:max-h-[38rem]"}`}
            aria-label="Guest source"
          >
            {settledLines.map((compiled, i) => {
              const active = current === i + 1
              const arriving = settled !== undefined && !compiled
              return (
                <div
                  key={i}
                  data-active-line={active || undefined}
                  className={`flex min-h-6 min-w-max items-baseline gap-3 px-4 sm:px-6 ${active ? "bg-brand/15" : ""}`}
                >
                  <span
                    aria-hidden="true"
                    className={`inline-flex w-4 shrink-0 justify-end text-right ${compiled ? "text-brand" : "text-[#a2a9b8]"}`}
                  >
                    {active ? (
                      <span className="size-3 self-center rounded-full border border-brand border-r-transparent motion-safe:animate-spin" />
                    ) : (
                      i + 1
                    )}
                  </span>
                  <code
                    className={`whitespace-pre ${text === null && !durable ? hideDuringTyping : ""} ${arriving ? "opacity-55" : ""}`}
                  >
                    <HighlightLine
                      text={visibleLines[i] ?? ""}
                      ranges={example.sourceLines[i]}
                    />
                  </code>
                </div>
              )
            })}
          </div>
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
              <pre className="mt-3 overflow-x-auto bg-transparent p-0 text-[12px] leading-5 text-inherit">
                <code>
                  <Highlight code={example.host} lines={example.hostLines} />
                </code>
              </pre>
            </details>
          ) : null}
        </div>
        <div className="flex min-w-0 flex-col items-center justify-center gap-3 border-t border-rule bg-[radial-gradient(var(--rule)_0.75px,transparent_0.85px)] bg-size-[12px_12px] px-3 py-6 sm:px-6 @min-[52rem]/example:border-t-0 @min-[52rem]/example:border-l">
          {children}
        </div>
      </div>
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-3 border-t border-rule bg-face px-4 py-3 sm:px-6">
        {footer ? (
          <div className="min-w-0 flex-1 basis-72">{footer}</div>
        ) : null}
        <p
          className="ml-auto text-xs text-muted"
          title="Compiling and running this example in this tab. Host effects and model chunk delays are left out."
        >
          <BrandText>ts0 time</BrandText>{" "}
          <span
            data-ts0-time
            className="font-mono text-sm font-medium tabular-nums text-ink"
          >
            {spent === null ? "–" : duration(spent)}
          </span>
        </p>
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
      {issue ? (
        <p role="alert" className="border-t border-rule px-4 py-3 text-sm">
          <BrandText>{issue}</BrandText>
        </p>
      ) : null}
    </div>
  )
}
export { Stage, delay, tokenize, panel, panelHeading, control }
export type { Run }
