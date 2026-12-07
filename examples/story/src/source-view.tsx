import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"
import { memo, useLayoutEffect, useMemo, useRef, useState } from "react"
import { parse } from "sugar-high/core"
import * as typescript from "sugar-high/lang/typescript"
import { sourceAt } from "./story"
import type { StorySnapshot } from "./story"
import { entryName } from "./story-elements"

type SourceRange = {
  readonly module?: string
  readonly line: number
  readonly endLine?: number
}

type SourceCodeProps = {
  source: string
  changed: ReadonlySet<number>
  active?: { readonly start: number; readonly end: number }
  // A new object scrolls to its line again.
  follow?: { readonly line: number }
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
}: SourceCodeProps & { name: string }) {
  const body = useRef<HTMLPreElement>(null)
  const lines = useMemo(() => highlightSource(source), [source])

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
  }, [active?.start, active?.end, source])

  useLayoutEffect(() => {
    const pane = body.current
    const line =
      follow && pane?.querySelector<HTMLElement>(`[data-line="${follow.line}"]`)
    if (pane && line) {
      pane.scrollTop = line.offsetTop - pane.clientHeight / 3
    }
  }, [follow, source])

  return (
    <>
      <div className="editor-header">
        <code>{name}</code>
        <span>{lines.length} lines · read only</span>
      </div>
      <pre ref={body} className="source-body" tabIndex={0}>
        <SourceLines lines={lines} changed={changed} />
      </pre>
    </>
  )
}

function SourceView({
  snapshot,
  changed,
  hover,
  follow,
}: {
  snapshot: StorySnapshot
  changed: ReadonlyMap<string | undefined, ReadonlySet<number>>
  hover?: SourceRange
  follow?: SourceRange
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
export type { SourceRange }
