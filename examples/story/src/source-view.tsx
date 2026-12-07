import { memo, useLayoutEffect, useRef } from "react"

type SourceViewProps = {
  source: string
  changed: ReadonlySet<number>
  active?: number
  // A new object scrolls to its line again.
  follow?: { readonly line: number }
}

const SourceLines = memo(function SourceLines({
  source,
  changed,
}: Pick<SourceViewProps, "source" | "changed">) {
  return source.split("\n").map((text, index) => (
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

function SourceView({ source, changed, active, follow }: SourceViewProps) {
  const body = useRef<HTMLPreElement>(null)
  const lineCount = source.split("\n").length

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
  }, [follow])

  return (
    <section className="source-view" aria-label="Story source">
      <div className="editor-header">
        <code>View.ts0.tsx</code>
        <span>{lineCount} lines · read only</span>
      </div>
      <pre ref={body} className="source-body" tabIndex={0}>
        <SourceLines source={source} changed={changed} />
      </pre>
    </section>
  )
}

export { SourceView }
