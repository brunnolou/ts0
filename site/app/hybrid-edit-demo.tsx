"use client"

import { createContext, use, useState, type ReactNode } from "react"
import type { SourceSpan } from "@ts0/core"
import { jsxElements, setLiteralProp } from "@ts0/core/source"
import {
  compileTsxView,
  defineCatalog,
  prop,
  renderTree,
  type CatalogRegistry,
} from "@ts0/react"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"
import { alertModuleSource, type LabExample } from "./examples"
import { BrandText } from "./brand"
import { HighlightLine } from "./highlight"
import { control, panel } from "./lab-stage"
import { syntaxLines } from "./syntax"

const catalog = defineCatalog({
  components: {
    Card: { children: true },
    Heading: { props: { text: prop.string() } },
    Subtitle: { props: { text: prop.string() } },
    ThresholdBadge: {
      props: { threshold: prop.number(), count: prop.number() },
    },
    PinTag: { props: { pinned: prop.boolean() } },
  },
})

type AlertSpan = SourceSpan & { readonly callSite: SourceSpan }
type AlertProp = "title" | "subtitle" | "threshold" | "pinned"
type EditProp = (
  key: AlertProp,
  value: string | number | boolean | undefined
) => void

const EditContext = createContext<{
  inspect: boolean
  span: AlertSpan
  edit: EditProp
} | null>(null)

function useEditContext() {
  const context = use(EditContext)
  if (!context) {
    throw new Error("Editable elements need an edit context.")
  }
  return context
}

function Card({ children }: { children?: ReactNode }) {
  const { inspect, span } = useEditContext()
  return (
    <div role="group" aria-label="Pipeline alert" className={panel}>
      <div className="border-b border-rule bg-face px-3 py-2">
        <span className="text-xs font-medium text-muted">Pipeline monitor</span>
        {inspect && (
          <div className="mt-1 font-mono text-[11px] leading-5 text-accent">
            <p>
              Component: {span.module} line {span.line}, col {span.column}
            </p>
            <p>
              Usage: page line {span.callSite.line}, col {span.callSite.column}
            </p>
          </div>
        )}
      </div>
      <div className="p-3">{children}</div>
    </div>
  )
}

function EditableText({
  propName,
  text,
}: {
  propName: "title" | "subtitle"
  text: string
}) {
  const { edit } = useEditContext()
  const label = propName === "title" ? "Title" : "Subtitle"
  return (
    <input
      type="text"
      aria-label={label}
      placeholder={label}
      maxLength={80}
      value={text}
      onChange={(event) => edit(propName, event.currentTarget.value)}
      className={`w-full min-w-0 border-b border-dashed border-rule bg-transparent px-1 py-1 caret-accent hover:border-accent focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-accent ${
        propName === "title"
          ? "text-lg font-semibold tracking-tight"
          : "text-sm text-muted"
      }`}
    />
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
            onClick={() => edit("threshold", threshold - 1)}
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
            onClick={() => edit("threshold", threshold + 1)}
          >
            +
          </button>
        </div>
      </div>
    </div>
  )
}

const toggleControl = `${control} aria-pressed:border-accent aria-pressed:bg-brand aria-pressed:text-brand-ink`

function PinTag({ pinned }: { pinned: boolean }) {
  const { edit } = useEditContext()
  return (
    <button
      type="button"
      className={`mt-3 ${toggleControl}`}
      aria-pressed={pinned}
      onClick={() => edit("pinned", pinned ? undefined : true)}
    >
      Pin
    </button>
  )
}

const components = {
  Card,
  Heading: ({ text }: { text: string }) => (
    <EditableText propName="title" text={text} />
  ),
  Subtitle: ({ text }: { text: string }) => (
    <EditableText propName="subtitle" text={text} />
  ),
  ThresholdBadge,
  PinTag,
} satisfies CatalogRegistry<typeof catalog>

function compilePreview(
  source: string,
  elements = jsxElements(source, { jsx: true })
) {
  const view = compileTsxView(source, {
    catalog,
    modules: { "lib:alert": alertModuleSource },
    jsxCallSites: true,
  })
  if (view.initialState !== undefined) {
    throw new Error("Expected a stateless alert card.")
  }
  const tree = view.render()
  const span = view.sourceOf(tree)
  const callSite = span?.callSites?.[0]
  if (
    span?.module !== "lib:alert" ||
    !callSite ||
    callSite.module !== undefined
  ) {
    throw new Error("Expected an alert card rendered from a page call site.")
  }
  const usage = elements.find(
    (element) =>
      element.name === "AlertCard" &&
      element.line === callSite.line &&
      element.column === callSite.column
  )
  if (!usage) {
    throw new Error("The editable card is missing its page usage.")
  }
  return {
    source,
    usage,
    span: { ...span, callSite },
    preview: renderTree(tree, components),
  }
}

function SourceLines({
  source,
  activeLine,
}: {
  source: string
  activeLine?: number
}) {
  const ranges = syntaxLines(source)
  return (
    <ol className="m-0 list-none py-3 font-mono text-xs leading-6">
      {source.split("\n").map((line, index) => {
        const active = activeLine === index + 1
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
  )
}

const sourceTab =
  "flex h-auto min-w-0 cursor-pointer flex-col items-start gap-0.5 border-b-2 border-transparent px-4 py-2.5 text-left text-xs text-[#c2c7d4] hover:text-white focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand data-selected:border-brand data-selected:text-brand sm:px-6"
const sourcePanel =
  "min-h-48 pt-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"

function HybridEditDemo({ example }: { example: LabExample }) {
  const [revision, setRevision] = useState(() => compilePreview(example.source))
  const [inspect, setInspect] = useState(false)
  const [file, setFile] = useState<string | null>("page")
  const [change, setChange] = useState<{ line: number; ms: number } | null>(
    null
  )
  const [issue, setIssue] = useState("")

  const edit: EditProp = (key, value) => {
    try {
      const start = performance.now()
      const { usage } = revision
      const change = setLiteralProp(usage, key, value)
      const next = compilePreview(change.source, change.elements)
      const ms = performance.now() - start
      setRevision(next)
      setChange({ line: usage.line, ms })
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
    setFile("page")
    setChange(null)
    setIssue("")
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule bg-face px-4 py-3 sm:px-6">
        <p className="max-w-[52ch] text-[15px] text-muted">
          <BrandText>{example.prompt}</BrandText>
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className={toggleControl}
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
          <EditContext value={{ inspect, span: revision.span, edit }}>
            {revision.preview}
          </EditContext>
        </div>
        <Tabs
          role="region"
          aria-label="Live TSX source"
          value={file}
          onValueChange={setFile}
          className="min-w-0 bg-[#1d2027] text-[#eceef4]"
        >
          <TabsList
            aria-label="Guest source"
            className="flex border-b border-white/15"
          >
            <TabsTab value="page" className={sourceTab}>
              <code>{example.file}</code>
              <span className="text-[#c2c7d4]">Page usage</span>
            </TabsTab>
            <TabsTab value="shared" className={sourceTab}>
              <code>lib:alert</code>
              <span className="text-[#c2c7d4]">Shared module</span>
            </TabsTab>
          </TabsList>
          <TabsPanel value="page" className={sourcePanel}>
            <SourceLines
              source={revision.source}
              activeLine={inspect ? revision.span.callSite.line : change?.line}
            />
          </TabsPanel>
          <TabsPanel value="shared" className={sourcePanel}>
            <SourceLines
              source={alertModuleSource}
              activeLine={inspect ? revision.span.line : undefined}
            />
          </TabsPanel>
        </Tabs>
      </div>
      <p
        role="status"
        className="border-t border-rule px-4 py-3 font-mono text-xs text-muted sm:px-6"
      >
        {issue ||
          (change
            ? `Updated <AlertCard> usage (line ${change.line}) in ${change.ms < 0.1 ? "<0.1" : change.ms.toFixed(1)} ms · 0 LLM calls · lib:alert untouched`
            : "0 LLM calls")}
      </p>
    </div>
  )
}

export { HybridEditDemo }
