"use client"

import { createContext, use, useState, type ReactNode } from "react"
import type { SourceSpan } from "@ts0/core"
import { jsxLiterals, replaceLiteral } from "@ts0/core/source"
import {
  compileTsxView,
  defineCatalog,
  prop,
  renderTree,
  type CatalogRegistry,
} from "@ts0/react"
import type { LabExample } from "./examples"
import { HighlightLine } from "./highlight"
import { Icon } from "./icons"
import { control, panel } from "./lab-stage"
import { syntaxLines } from "./syntax"

const catalog = defineCatalog({
  components: {
    AlertCard: { children: true },
    Title: { props: { text: prop.string() } },
    Subtitle: { props: { text: prop.string() } },
    ThresholdBadge: {
      props: { threshold: prop.number(), count: prop.number() },
    },
  },
})

const EditContext = createContext<{
  inspect: boolean
  positions: ReadonlyMap<string, SourceSpan>
  edit: (name: string, key: string, value: string | number) => void
} | null>(null)

function useEditContext() {
  const context = use(EditContext)
  if (!context) {
    throw new Error("Editable elements need an edit context.")
  }
  return context
}

function SourcePosition({ name }: { name: string }) {
  const { inspect, positions } = useEditContext()
  const position = positions.get(name)
  if (!inspect || !position) {
    return null
  }
  return (
    <span className="block font-mono text-[11px] leading-5 text-accent">
      Line {position.line}, Col {position.column}
    </span>
  )
}

function AlertCard({ children }: { children?: ReactNode }) {
  return (
    <div role="group" aria-label="Pipeline alert" className={panel}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-rule bg-face px-3 py-2">
        <span className="text-xs font-medium text-muted">Pipeline monitor</span>
        <SourcePosition name="AlertCard" />
      </div>
      <div className="p-3">{children}</div>
    </div>
  )
}

function EditableText({
  name,
  text,
}: {
  name: "Title" | "Subtitle"
  text: string
}) {
  const { edit } = useEditContext()
  return (
    <div>
      <input
        type="text"
        aria-label={name}
        placeholder={name}
        maxLength={80}
        value={text}
        onChange={(event) => edit(name, "text", event.currentTarget.value)}
        className={`w-full min-w-0 border-b border-dashed border-rule bg-transparent px-1 py-1 caret-accent hover:border-accent focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-accent ${
          name === "Title"
            ? "text-lg font-semibold tracking-tight"
            : "text-sm text-muted"
        }`}
      />
      <SourcePosition name={name} />
    </div>
  )
}

function ThresholdBadge({
  threshold,
  count,
}: {
  threshold: number
  count: number
}) {
  const { edit } = useEditContext()
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="text-xs text-muted">
          <strong className="mr-1 font-mono text-xl font-medium text-ink">
            {count}
          </strong>
          at risk
        </p>
        <p
          className={`text-xs font-medium ${count >= threshold ? "text-accent" : "text-muted"}`}
        >
          {count >= threshold ? "Alert active" : "Below threshold"}
        </p>
      </div>
      <div role="group" aria-label="Alert threshold">
        <p className="mb-1 text-xs font-medium text-muted">Threshold</p>
        <div className="inline-flex items-center gap-2">
          <button
            type="button"
            className={control}
            aria-label="Decrease threshold"
            disabled={threshold === 0}
            onClick={() => edit("ThresholdBadge", "threshold", threshold - 1)}
          >
            −
          </button>
          <span className="min-w-[2ch] text-center font-mono text-sm tabular-nums">
            {threshold}
          </span>
          <button
            type="button"
            className={control}
            aria-label="Increase threshold"
            onClick={() => edit("ThresholdBadge", "threshold", threshold + 1)}
          >
            +
          </button>
        </div>
        <SourcePosition name="ThresholdBadge" />
      </div>
    </div>
  )
}

const components = {
  AlertCard,
  Title: ({ text }: { text: string }) => (
    <EditableText name="Title" text={text} />
  ),
  Subtitle: ({ text }: { text: string }) => (
    <EditableText name="Subtitle" text={text} />
  ),
  ThresholdBadge,
} satisfies CatalogRegistry<typeof catalog>

function compilePreview(source: string) {
  const view = compileTsxView(source, { catalog })
  if (view.initialState !== undefined) {
    throw new Error("Expected a stateless alert card.")
  }
  const tree = view.render()
  const positions = new Map<string, SourceSpan>()
  if (tree && typeof tree !== "string") {
    for (const node of [tree, ...tree.children]) {
      if (typeof node !== "string" && node.type !== null) {
        const position = view.sourceOf(node)
        if (position) {
          positions.set(node.type, position)
        }
      }
    }
  }
  return { source, positions, preview: renderTree(tree, components) }
}

function HybridEditDemo({ example }: { example: LabExample }) {
  const [revision, setRevision] = useState(() => compilePreview(example.source))
  const [inspect, setInspect] = useState(false)
  const [change, setChange] = useState<{ line: number; ms: number } | null>(
    null
  )
  const [issue, setIssue] = useState("")

  function edit(name: string, key: string, value: string | number) {
    try {
      const start = performance.now()
      const position = revision.positions.get(name)
      if (!position) {
        throw new Error("The editable element is missing its source position.")
      }
      const literal = jsxLiterals(revision.source, { jsx: true }).find(
        (literal) =>
          literal.kind === "prop" &&
          literal.key === key &&
          literal.element.line === position.line &&
          literal.element.column === position.column
      )
      if (!literal) {
        throw new Error("The editable literal is missing.")
      }
      if (literal.value === value) {
        return
      }
      const next = compilePreview(replaceLiteral(literal, value))
      const ms = performance.now() - start
      setRevision(next)
      setChange({ line: position.line, ms })
      setIssue("")
    } catch {
      setIssue(
        "Couldn’t apply this edit. Try a different value or reset the card."
      )
    }
  }

  function reset() {
    setRevision(compilePreview(example.source))
    setInspect(false)
    setChange(null)
    setIssue("")
  }

  const ranges = syntaxLines(revision.source)
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule bg-face px-4 py-3 sm:px-6">
        <p className="max-w-[52ch] text-[15px] text-muted">{example.prompt}</p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className={`${control} aria-pressed:border-accent aria-pressed:bg-brand aria-pressed:text-brand-ink`}
            aria-pressed={inspect}
            onClick={() => setInspect((value) => !value)}
          >
            Inspect
          </button>
          <button type="button" className={control} onClick={reset}>
            Reset
          </button>
        </div>
      </div>
      <div className="grid @min-[52rem]/example:grid-cols-[1fr_1.2fr]">
        <div className="canvas-dots flex min-w-0 items-center p-4 sm:p-6">
          <EditContext value={{ inspect, positions: revision.positions, edit }}>
            {revision.preview}
          </EditContext>
        </div>
        <div
          role="region"
          aria-label="Live TSX source"
          className="min-w-0 bg-[#1d2027] text-[#eceef4]"
        >
          <div className="flex items-center gap-2 border-b border-white/15 px-4 py-3 font-mono text-xs sm:px-6">
            <Icon name="code" />
            <code>{example.file}</code>
          </div>
          <ol className="m-0 list-none py-3 font-mono text-xs leading-6">
            {revision.source.split("\n").map((line, index) => {
              const active = change?.line === index + 1
              return (
                <li
                  key={index}
                  data-active-line={active || undefined}
                  className={`flex gap-3 px-4 sm:px-6 ${active ? "bg-brand/15" : ""}`}
                >
                  <span
                    aria-hidden="true"
                    className={`w-4 shrink-0 text-right ${active ? "font-bold text-brand" : "text-[#a2a9b8]"}`}
                  >
                    {index + 1}
                  </span>
                  <code className="min-w-0 wrap-anywhere whitespace-pre-wrap">
                    <HighlightLine text={line} ranges={ranges[index] ?? []} />
                  </code>
                </li>
              )
            })}
          </ol>
        </div>
      </div>
      <p
        role="status"
        className="border-t border-rule px-4 py-3 font-mono text-xs text-muted sm:px-6"
      >
        {issue ||
          (change
            ? `Rewrote line ${change.line} in ${change.ms < 0.1 ? "<0.1" : change.ms.toFixed(1)} ms · 0 LLM calls`
            : "0 LLM calls")}
      </p>
    </div>
  )
}

export { HybridEditDemo }
