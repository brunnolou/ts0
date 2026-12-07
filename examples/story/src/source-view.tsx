import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"
import { memo, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { SourceSpan } from "@ts0/core"
import { sourceAt } from "./story"
import type { StorySnapshot } from "./story"
import { entryName, sourceLines } from "./story-elements"

type SourceCodeProps = {
  source: string
  changed: ReadonlySet<number>
  active?: number
  // A new object scrolls to its line again.
  follow?: { readonly line: number }
}
const unchanged: ReadonlySet<number> = new Set()

const SourceLines = memo(function SourceLines({
  lines,
  changed,
}: {
  lines: readonly string[]
  changed: ReadonlySet<number>
}) {
  return lines.map((text, index) => (
    <span
      key={index}
      className="source-line"
      data-line={index + 1}
      data-changed={changed.has(index + 1) ? "" : undefined}
    >
      <span className="source-number" aria-hidden="true">
        {index + 1}
      </span>
      {text}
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
  const lines = useMemo(() => sourceLines(source), [source])

  // Toggle the active line without re-rendering every line on hover.
  useLayoutEffect(() => {
    const line =
      active === undefined
        ? null
        : body.current?.querySelector(`[data-line="${active}"]`)
    line?.setAttribute("data-active", "")
    return () => line?.removeAttribute("data-active")
  }, [active, source])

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
  hover?: SourceSpan
  follow?: SourceSpan
}) {
  const [navigation, setNavigation] = useState<{
    module?: string
    follow?: SourceSpan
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
        active={activeLine?.module === module ? activeLine?.line : undefined}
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
