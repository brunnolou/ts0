"use client"

import { Button } from "@ui-sdk/react/button"
import { Textarea } from "@ui-sdk/react/textarea"
import { Play } from "pixelarticons/react/Play.js"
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
import { guestSyntaxLines } from "./syntax"

const editorButton =
  "h-auto min-h-8 rounded-none border border-white/35 bg-transparent py-1 text-xs font-medium text-[#eceef4] hover:border-brand hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
const guestDiagnosticColor = `${colors.class} [--sh-class:#8b4234] dark:[--sh-class:initial]`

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
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b border-white/15 px-4 py-2 sm:px-6">
        {header ? (
          <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2">
            {header}
          </div>
        ) : null}
        <div className="ml-auto flex gap-2 [@media(scripting:none)]:invisible">
          <Button
            type="button"
            aria-label={`Restore original · ${file}`}
            className={`${editorButton} px-2`}
            onClick={() => {
              setDraft({ base: source, text: original })
              editor.current?.focus({ preventScroll: true })
            }}
          >
            Restore
          </Button>
          <Button
            type="submit"
            aria-label={`Run code · ${file}`}
            aria-keyshortcuts="Control+Enter Meta+Enter"
            title="Run now (Ctrl/⌘ + Enter)"
            className={`${editorButton} w-8 px-0`}
          >
            <Play aria-hidden="true" className="size-4 shrink-0" />
          </Button>
        </div>
      </div>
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
              const running = activeLine === line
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
                  <code
                    className={`whitespace-pre [font:inherit] ${compiledThrough !== undefined && !compiled ? "opacity-55" : ""} ${streaming?.hidden ? "[@media(scripting:enabled)_and_(prefers-reduced-motion:no-preference)]:invisible" : ""}`}
                  >
                    <HighlightLine
                      text={visible[index] ?? ""}
                      ranges={ranges[index] ?? []}
                    />
                  </code>
                </li>
              )
            })}
          </ol>
        </div>
        <Textarea
          ref={editor}
          aria-label={`Guest source · ${file}`}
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
