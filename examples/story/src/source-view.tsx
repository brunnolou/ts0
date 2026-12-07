import { Button } from "@ui-sdk/react/button"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import type { KeyboardEvent } from "react"
import { parse } from "sugar-high/core"
import * as typescript from "sugar-high/lang/typescript"
import { errorText, sourceAt } from "./story"
import type { StoryError, StoryResult, StorySnapshot } from "./story"
import { entryName } from "./story-elements"

type SourceRange = {
  readonly module?: string
  readonly line: number
  readonly endLine?: number
}

type SourceWrite = (
  module: string | undefined,
  base: string,
  next: string
) => Promise<StoryResult | undefined>

type SourceCodeProps = {
  source: string
  changed: ReadonlySet<number>
  active?: { readonly start: number; readonly end: number }
  // A new object scrolls to its line again.
  follow?: { readonly line: number }
  onWrite?: (base: string, next: string) => Promise<StoryResult | undefined>
  disabled?: boolean
}
const unchanged: ReadonlySet<number> = new Set()
const syntaxTokens = new Set([
  "keyword",
  "string",
  "entity",
  "class",
  "property",
  "comment",
  "sign",
])

type SyntaxSegment = readonly [type: string | undefined, text: string]

function highlightSource(source: string): SyntaxSegment[][] {
  const normalized = source.replace(/\r\n|[\r\u2028\u2029]/g, "\n")
  return parse(normalized, typescript).lines.map(({ tokens }) => {
    const segments: SyntaxSegment[] = []
    for (const { type, value } of tokens) {
      if (!value) {
        continue
      }
      const kind = syntaxTokens.has(type) ? type : undefined
      const previous = segments.at(-1)
      if (previous && previous[0] === kind) {
        segments[segments.length - 1] = [kind, previous[1] + value]
      } else {
        segments.push([kind, value])
      }
    }
    return segments
  })
}

const SourceLines = memo(function SourceLines({
  lines,
  changed,
}: {
  lines: readonly SyntaxSegment[][]
  changed: ReadonlySet<number>
}) {
  return lines.map((segments, index) => (
    <span
      key={index}
      className="source-line"
      data-line={index + 1}
      data-changed={changed.has(index + 1) ? "" : undefined}
    >
      <span className="source-number" aria-hidden="true">
        {index + 1}
      </span>
      {segments.map(([kind, text], part) =>
        kind ? (
          <span key={part} className={`tok-${kind}`}>
            {text}
          </span>
        ) : (
          text
        )
      )}
      {"\n"}
    </span>
  ))
})

function SourceCode({
  name,
  source,
  changed,
  active,
  follow,
  onWrite,
  disabled,
}: SourceCodeProps & { name: string }) {
  const body = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState<{ base: string; value: string }>()
  const [error, setError] = useState<{
    base: string
    value: string
    detail: StoryError
  }>()
  const value = draft?.base === source ? draft.value : source
  const dirty = value !== source
  const activeError =
    error && error.base === source && error.value === value
      ? error.detail
      : undefined
  const lines = useMemo(() => highlightSource(value), [value])
  const commit = useCallback(
    async (next: string) => {
      if (!onWrite || disabled || next === source) {
        return
      }
      const result = await onWrite(source, next)
      if (!result) {
        return
      }
      if (!result.ok) {
        setError({ base: source, value: next, detail: result.error })
      } else {
        setError(undefined)
      }
    },
    [disabled, onWrite, source]
  )

  useEffect(() => {
    if (!onWrite || disabled || !dirty) {
      return
    }
    const timer = setTimeout(() => {
      void commit(value)
    }, 220)
    return () => clearTimeout(timer)
  }, [commit, dirty, disabled, onWrite, value])

  // Toggle the active range without re-rendering every line on hover or selection.
  useLayoutEffect(() => {
    const pane = body.current
    if (!pane || !active) {
      return
    }
    const start = Math.max(1, active.start)
    const end = Math.max(start, active.end)
    const marked: Element[] = []
    for (let number = start; number <= end; number++) {
      const line = pane.querySelector(`[data-line="${number}"]`)
      if (line) {
        line.setAttribute("data-active", "")
        marked.push(line)
      }
    }
    return () => {
      for (const line of marked) {
        line.removeAttribute("data-active")
      }
    }
  }, [active?.start, active?.end, value])

  useLayoutEffect(() => {
    const pane = body.current
    if (!pane || !follow || dirty) {
      return
    }
    const line = pane.querySelector<HTMLElement>(`[data-line="${follow.line}"]`)
    if (line) {
      pane.scrollTop = line.offsetTop - pane.clientHeight / 3
    }
  }, [dirty, follow, source])

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Tab" && !event.shiftKey && !event.altKey) {
      event.preventDefault()
      const input = event.currentTarget
      const start = input.selectionStart
      const end = input.selectionEnd
      const next = value.slice(0, start) + "  " + value.slice(end)
      setDraft({ base: source, value: next })
      requestAnimationFrame(() => {
        input.selectionStart = start + 2
        input.selectionEnd = start + 2
      })
      return
    }
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault()
      void commit(value)
    }
  }

  const editable = onWrite !== undefined
  return (
    <>
      <div className="editor-header">
        <code>{name}</code>
        <span>
          {lines.length} lines ·{" "}
          {!editable
            ? "read only"
            : disabled
              ? "streaming"
              : activeError
                ? "unsaved error"
                : dirty
                  ? "editing"
                  : "editable"}
        </span>
      </div>
      {activeError && (
        <div className="source-error" role="alert">
          <span>{errorText(activeError)}</span>
          <Button
            onClick={() => {
              setDraft(undefined)
              setError(undefined)
            }}
          >
            Revert
          </Button>
        </div>
      )}
      <div
        ref={body}
        className="source-body"
        tabIndex={editable ? undefined : 0}
      >
        <div className="source-canvas">
          <pre className="source-lines" aria-hidden={editable || undefined}>
            <SourceLines lines={lines} changed={changed} />
          </pre>
          {editable && (
            <textarea
              className="source-input"
              aria-label={`Edit ${name}`}
              value={value}
              disabled={disabled}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              autoComplete="off"
              wrap="off"
              onChange={(event) => {
                setDraft({ base: source, value: event.target.value })
                setError(undefined)
              }}
              onBlur={() => {
                if (dirty) {
                  void commit(value)
                }
              }}
              onKeyDown={onKeyDown}
            />
          )}
        </div>
      </div>
    </>
  )
}

function SourceView({
  snapshot,
  changed,
  hover,
  follow,
  onWrite,
  disabled,
}: {
  snapshot: StorySnapshot
  changed: ReadonlyMap<string | undefined, ReadonlySet<number>>
  hover?: SourceRange
  follow?: SourceRange
  onWrite?: SourceWrite
  disabled?: boolean
}) {
  const [navigation, setNavigation] = useState<{
    module?: string
    follow?: SourceRange
  }>()
  const selected =
    navigation?.follow === follow ? navigation?.module : follow?.module
  const active =
    sourceAt(snapshot, selected) === undefined ? undefined : selected
  const module = hover ? hover.module : active
  function code(module?: string) {
    const activeLine = hover ?? follow
    return (
      <SourceCode
        key={module ?? ""}
        name={module ?? entryName}
        source={sourceAt(snapshot, module) ?? snapshot.source}
        changed={changed.get(module) ?? unchanged}
        active={
          activeLine && activeLine.module === module
            ? {
                start: activeLine.line,
                end: activeLine.endLine ?? activeLine.line,
              }
            : undefined
        }
        follow={follow?.module === module ? follow : undefined}
        onWrite={
          onWrite ? (base, next) => onWrite(module, base, next) : undefined
        }
        disabled={disabled}
      />
    )
  }
  const sources = [undefined, ...snapshot.modules]
  return (
    <section className="source-view" aria-label="Story source">
      {snapshot.modules.length ? (
        <Tabs
          value={module ?? ""}
          onValueChange={(value) =>
            setNavigation({ module: value || undefined, follow })
          }
          className="source-tabs"
        >
          <TabsList aria-label="Source files">
            {sources.map((file) => (
              <TabsTab key={file ?? ""} value={file ?? ""}>
                {file ?? entryName}
              </TabsTab>
            ))}
          </TabsList>
          {sources.map((file) => (
            <TabsPanel
              key={file ?? ""}
              value={file ?? ""}
              className="source-file"
            >
              {module === file && code(file)}
            </TabsPanel>
          ))}
        </Tabs>
      ) : (
        code()
      )}
    </section>
  )
}

export { SourceView }
export type { SourceRange, SourceWrite }
