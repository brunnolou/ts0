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

type ModuleDraft = {
  readonly base: string
  readonly value: string
  readonly error?: { readonly value: string; readonly detail: StoryError }
}

type PendingCommit = {
  readonly base: string
  readonly sent: string
}

type SourceCodeProps = {
  source: string
  changed: ReadonlySet<number>
  active?: { readonly start: number; readonly end: number }
  // A new object scrolls to its line again.
  follow?: { readonly line: number }
  draft?: ModuleDraft
  pending?: PendingCommit
  commitCount: number
  onDraftChange?: (next: ModuleDraft | undefined) => void
  onCommit?: (base: string, next: string) => Promise<void>
  editable: boolean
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

function resolveDraft(
  source: string,
  draft?: ModuleDraft,
  pending?: PendingCommit
) {
  if (!draft) {
    return undefined
  }
  if (draft.base === source) {
    return draft
  }
  // Keep in-flight edits while our own write finishes publishing.
  if (pending && pending.base === draft.base && pending.sent === source) {
    return { ...draft, base: source }
  }
  return undefined
}

function shouldAutoCommit({
  editable,
  disabled,
  dirty,
  pending,
  activeError,
}: {
  editable: boolean
  disabled?: boolean
  dirty: boolean
  pending?: PendingCommit
  activeError?: StoryError
}) {
  return editable && !disabled && dirty && !pending && !activeError
}

function SourceCode({
  name,
  source,
  changed,
  active,
  follow,
  draft,
  pending,
  commitCount,
  onDraftChange,
  onCommit,
  editable,
  disabled,
}: SourceCodeProps & { name: string }) {
  const body = useRef<HTMLDivElement>(null)
  const linesRef = useRef<HTMLPreElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const current = resolveDraft(source, draft, pending)
  const value = current ? current.value : source
  const dirty = value !== source
  const activeError =
    current?.error && current.error.value === value
      ? current.error.detail
      : undefined
  const lines = useMemo(() => highlightSource(value), [value])

  const syncScroll = useCallback(() => {
    const input = inputRef.current
    const preview = linesRef.current
    if (input && preview) {
      preview.scrollTop = input.scrollTop
      preview.scrollLeft = input.scrollLeft
    }
  }, [])

  useEffect(() => {
    if (
      !onCommit ||
      !shouldAutoCommit({ editable, disabled, dirty, pending, activeError })
    ) {
      return
    }
    const timer = setTimeout(() => {
      void onCommit(source, value)
    }, 220)
    return () => clearTimeout(timer)
  }, [
    activeError,
    commitCount,
    dirty,
    disabled,
    editable,
    onCommit,
    pending,
    source,
    value,
  ])

  // Toggle the active range without re-rendering every line on hover or selection.
  useLayoutEffect(() => {
    const pane = linesRef.current ?? body.current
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
    const scroller = editable ? inputRef.current : body.current
    const container = linesRef.current ?? body.current
    if (!scroller || !container || !follow || dirty) {
      return
    }
    const line = container.querySelector<HTMLElement>(
      `[data-line="${follow.line}"]`
    )
    if (line) {
      const top = Math.max(0, line.offsetTop - scroller.clientHeight / 3)
      scroller.scrollTop = top
      syncScroll()
    }
  }, [dirty, editable, follow, source, syncScroll])

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Tab" && !event.shiftKey && !event.altKey) {
      event.preventDefault()
      const input = event.currentTarget
      const start = input.selectionStart
      const end = input.selectionEnd
      const next = value.slice(0, start) + "  " + value.slice(end)
      onDraftChange?.({ base: source, value: next })
      requestAnimationFrame(() => {
        input.selectionStart = start + 2
        input.selectionEnd = start + 2
      })
      return
    }
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault()
      if (onCommit && dirty) {
        void onCommit(source, value)
      }
    }
  }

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
          <Button onClick={() => onDraftChange?.(undefined)}>Revert</Button>
        </div>
      )}
      <div
        ref={body}
        className="source-body"
        data-editable={editable ? "" : undefined}
        tabIndex={editable ? undefined : 0}
      >
        <pre
          ref={linesRef}
          className="source-lines"
          aria-hidden={editable || undefined}
        >
          <span className="source-lines-inner">
            <SourceLines lines={lines} changed={changed} />
          </span>
        </pre>
        {editable && (
          <textarea
            ref={inputRef}
            className="source-input"
            aria-label={`Edit ${name}`}
            value={value}
            disabled={disabled}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            wrap="off"
            onScroll={syncScroll}
            onChange={(event) => {
              onDraftChange?.({ base: source, value: event.target.value })
            }}
            onBlur={() => {
              if (onCommit && dirty && !activeError) {
                void onCommit(source, value)
              }
            }}
            onKeyDown={onKeyDown}
          />
        )}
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
  const [drafts, setDrafts] = useState<Readonly<Record<string, ModuleDraft>>>(
    {}
  )
  const [commitCount, setCommitCount] = useState(0)
  const pendingCommits = useRef(new Map<string, PendingCommit>())
  const selected =
    navigation?.follow === follow ? navigation?.module : follow?.module
  const active =
    sourceAt(snapshot, selected) === undefined ? undefined : selected
  const module = hover ? hover.module : active

  const updateDraft = useCallback(
    (key: string, next: ModuleDraft | undefined) => {
      setDrafts((previous) => {
        if (next === undefined) {
          if (!(key in previous)) {
            return previous
          }
          const copy = { ...previous }
          delete copy[key]
          return copy
        }
        return { ...previous, [key]: next }
      })
    },
    []
  )

  const commitModule = useCallback(
    async (
      target: string | undefined,
      base: string,
      next: string
    ): Promise<void> => {
      const key = target ?? ""
      if (
        !onWrite ||
        disabled ||
        next === base ||
        pendingCommits.current.has(key)
      ) {
        return
      }
      const pending: PendingCommit = { base, sent: next }
      pendingCommits.current.set(key, pending)
      try {
        const result = await onWrite(target, base, next)
        if (!result) {
          return
        }
        if (!result.ok) {
          setDrafts((previous) => {
            const current = previous[key]
            if (!current || current.value !== next) {
              return previous
            }
            return {
              ...previous,
              [key]: {
                ...current,
                error: { value: next, detail: result.error },
              },
            }
          })
          return
        }
        setDrafts((previous) => {
          const current = previous[key]
          if (!current) {
            return previous
          }
          if (current.value === next) {
            const copy = { ...previous }
            delete copy[key]
            return copy
          }
          // Preserve keystrokes typed while writeFile was in flight by rebasing
          // the draft onto the newly committed source.
          return {
            ...previous,
            [key]: { base: next, value: current.value },
          }
        })
      } finally {
        if (pendingCommits.current.get(key) === pending) {
          pendingCommits.current.delete(key)
        }
        setCommitCount((count) => count + 1)
      }
    },
    [disabled, onWrite]
  )

  function code(target?: string) {
    const key = target ?? ""
    const activeLine = hover ?? follow
    return (
      <SourceCode
        key={key}
        name={target ?? entryName}
        source={sourceAt(snapshot, target) ?? snapshot.source}
        changed={changed.get(target) ?? unchanged}
        active={
          activeLine && activeLine.module === target
            ? {
                start: activeLine.line,
                end: activeLine.endLine ?? activeLine.line,
              }
            : undefined
        }
        follow={follow?.module === target ? follow : undefined}
        draft={drafts[key]}
        pending={pendingCommits.current.get(key)}
        commitCount={commitCount}
        onDraftChange={(next) => updateDraft(key, next)}
        onCommit={(base, next) => commitModule(target, base, next)}
        editable={onWrite !== undefined}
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

export { resolveDraft, shouldAutoCommit, SourceView }
export type { ModuleDraft, PendingCommit, SourceRange, SourceWrite }
