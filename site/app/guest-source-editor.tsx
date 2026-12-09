"use client"

import { Textarea } from "@ui-sdk/react/textarea"
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { colors, HighlightLine, type ColorRange } from "./highlight"
import type { GuestDiagnostic } from "./guest-diagnostic"
import { guestSyntaxLines } from "./syntax"

const guestDiagnosticColor = `${colors.class} [--sh-class:#8b4234] dark:[--sh-class:initial]`

function DiagnosticUnderline({
  text,
  column,
}: {
  text: string
  column: number
}) {
  const at = column - 1
  if (!Number.isInteger(at) || at < 0 || at > text.length) {
    return null
  }
  const token = text.slice(at).match(/^[\w$]+|^./u)?.[0]
  return (
    <span className="absolute start-0 top-0 whitespace-pre text-transparent">
      {text.slice(0, at)}
      <span
        data-guest-error
        className="underline decoration-[#ff7474] decoration-wavy underline-offset-2 [text-decoration-skip-ink:none]"
      >
        {token?.trim() ? token : "\u00a0"}
      </span>
    </span>
  )
}

function GuestSourceEditor({
  file,
  source,
  original,
  lines,
  markdown = false,
  header,
  viewportClassName,
  stream,
  activeLine,
  inspected,
  diagnostic,
  onRun,
}: {
  file: string
  source: string
  original: string
  lines?: ColorRange[][]
  markdown?: boolean
  header?: ReactNode
  viewportClassName?: string
  stream?: { text: string; compiledThrough?: number; hidden: boolean }
  activeLine?: number
  inspected?: { line: number; endLine: number }
  diagnostic?: GuestDiagnostic
  onRun: (source: string) => boolean | void
}) {
  const [draft, setDraft] = useState<{ base: string; text: string }>()
  const [composing, setComposing] = useState(false)
  const editor = useRef<HTMLTextAreaElement>(null)
  const paint = useRef<HTMLDivElement>(null)
  const pending = useRef<ReturnType<typeof setTimeout>>(undefined)
  const draftText = draft?.base === source ? draft.text : undefined
  const value = draftText ?? source
  const ranges = useMemo(
    () =>
      value === source && lines ? lines : guestSyntaxLines(value, markdown),
    [value, source, lines, markdown]
  )
  const streaming = draftText === undefined ? stream : undefined
  const visible = (streaming?.text ?? value).split("\n")
  const rows = value.split("\n")
  const restingLines = original.split("\n").length
  const span = diagnostic?.source === value ? diagnostic.span : undefined
  const position = span?.module && span.module !== file ? undefined : span

  function runSource() {
    clearTimeout(pending.current)
    if (onRun(value) !== false) {
      setDraft(undefined)
    }
  }

  const runAfterPause = useEffectEvent(runSource)
  useEffect(() => {
    if (draftText === undefined || draftText === source || composing) {
      return
    }
    pending.current = setTimeout(runAfterPause, 500)
    return () => clearTimeout(pending.current)
  }, [draftText, source, composing])

  function syncScroll(input: HTMLTextAreaElement) {
    if (paint.current) {
      paint.current.scrollTop = input.scrollTop
      paint.current.scrollLeft = input.scrollLeft
    }
  }

  useLayoutEffect(() => {
    const input = editor.current
    if (!input) {
      return
    }
    if (
      streaming?.compiledThrough !== undefined &&
      streaming.text.length < source.length &&
      document.activeElement !== input
    ) {
      const row = paint.current?.querySelector<HTMLElement>(
        `li[data-source-line="${visible.length}"]`
      )
      if (row) {
        const bottom = row.offsetTop + row.offsetHeight * 2
        if (bottom > input.scrollTop + input.clientHeight) {
          input.scrollTop = bottom - input.clientHeight
        } else if (row.offsetTop < input.scrollTop) {
          input.scrollTop = row.offsetTop
        }
      }
    }
    syncScroll(input)
  }, [
    streaming?.compiledThrough,
    streaming?.text,
    visible.length,
    source.length,
    value,
  ])

  return (
    <form
      className="flex min-h-0 min-w-0 flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault()
        runSource()
      }}
    >
      {header && (
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b border-white/15 px-4 py-3 sm:px-6">
          {header}
        </div>
      )}
      <div
        className={`relative min-w-0 overflow-hidden font-mono text-base leading-6 [--code-gutter:2rem] [--code-pad:1rem] sm:text-[13px] sm:[--code-pad:1.5rem] [tab-size:4] [font-variant-ligatures:none] ${viewportClassName ?? ""}`}
      >
        <div aria-hidden="true" className="invisible whitespace-pre py-3">
          {"\n".repeat(restingLines - 1)}
          {"\u200b"}
        </div>
        <div
          ref={paint}
          aria-label="Guest source"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-auto [scrollbar-color:transparent_transparent]"
        >
          <ol className="m-0 list-none py-3">
            {rows.map((_, index) => {
              const line = index + 1
              const running = value === source && activeLine === line
              const highlighted =
                inspected && line >= inspected.line && line <= inspected.endLine
              const compiledThrough = streaming?.compiledThrough
              const compiled =
                compiledThrough !== undefined && line <= compiledThrough
              return (
                <li
                  key={index}
                  data-source-line={line}
                  data-active-line={running || highlighted || undefined}
                  className={`flex min-h-6 w-max min-w-full px-(--code-pad) ${running || highlighted ? "bg-brand/15" : ""}`}
                >
                  <span
                    className={`inline-flex w-(--code-gutter) shrink-0 justify-end pr-3 text-right ${compiled || highlighted ? "text-brand" : "text-[#a2a9b8]"}`}
                  >
                    {running ? (
                      <span className="size-3 self-center rounded-full border border-brand border-r-transparent motion-safe:animate-spin" />
                    ) : (
                      line
                    )}
                  </span>
                  <span className="relative whitespace-pre">
                    <code
                      className={`[font:inherit] ${compiledThrough !== undefined && !compiled ? "opacity-55" : ""} ${streaming?.hidden ? "[@media(scripting:enabled)_and_(prefers-reduced-motion:no-preference)]:invisible" : ""}`}
                    >
                      <HighlightLine
                        text={visible[index] ?? ""}
                        ranges={ranges[index] ?? []}
                      />
                    </code>
                    {position?.line === line && (
                      <DiagnosticUnderline
                        text={visible[index] ?? ""}
                        column={position.column}
                      />
                    )}
                  </span>
                </li>
              )
            })}
          </ol>
        </div>
        <Textarea
          ref={editor}
          aria-label={`Guest source · ${file}`}
          aria-keyshortcuts="Control+Enter Meta+Enter"
          value={value}
          onValueChange={(text) => setDraft({ base: source, text })}
          onScroll={(event) => syncScroll(event.currentTarget)}
          onCompositionStart={() => {
            clearTimeout(pending.current)
            setComposing(true)
          }}
          onCompositionEnd={() => setComposing(false)}
          onKeyDown={(event) => {
            if (
              event.key === "Escape" &&
              !event.nativeEvent.isComposing &&
              draftText !== undefined
            ) {
              event.preventDefault()
              setDraft(undefined)
            }
          }}
          submitShortcut="mod+enter"
          autoCapitalize="off"
          autoComplete="off"
          spellCheck={false}
          maxLength={65_536}
          wrap="off"
          className="absolute inset-0 block size-full min-h-0 max-w-none resize-none overflow-auto rounded-none border-0 bg-transparent py-3 pr-(--code-pad) pl-[calc(var(--code-pad)+var(--code-gutter))] text-transparent caret-brand shadow-none outline-none! [font:inherit] [font-variant-ligatures:inherit] [tab-size:inherit] [-webkit-text-fill-color:transparent] selection:bg-brand/30 selection:text-transparent [@media(scripting:none)]:invisible"
        />
      </div>
    </form>
  )
}

export { GuestSourceEditor, guestDiagnosticColor }
