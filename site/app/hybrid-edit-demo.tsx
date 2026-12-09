"use client"

import {
  cloneElement,
  isValidElement,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react"
import type { SourceSpan } from "@ts0/core"
import {
  jsxElements,
  replaceLiteral,
  setLiteralProp,
  type JsxEdit,
  type JsxElement,
} from "@ts0/core/source"
import {
  compileTsxView,
  defineCatalog,
  prop,
  renderTree,
  type CatalogRegistry,
  type JsxElementSpan,
  type ValidatedTreeNode,
} from "@ts0/react"
import { Button } from "@ui-sdk/react/button"
import { Field, FieldLabel } from "@ui-sdk/react/field"
import { Input } from "@ui-sdk/react/input"
import { Switch, SwitchThumb } from "@ui-sdk/react/switch"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"
import { Toggle } from "@ui-sdk/react/toggle"
import { BrandText } from "./brand"
import { RestartButton } from "./controls"
import { sectionModuleSource, type LabExample } from "./examples"
import { HighlightLine } from "./highlight"
import { GuestSourceEditor } from "./guest-source-editor"
import { Link } from "pixelarticons/react/Link.js"
import { control, duration, panel } from "./lab-stage"
import { syntaxLines } from "./syntax"

const sectionModule = "lib:section"
const sectionTones = ["subtle", "bordered", "accent"] as const
const headingSizes = ["sm", "md", "lg"] as const
const bodyTones = ["muted", "ink"] as const
const badgeTones = ["accent", "neutral"] as const
const catalog = defineCatalog({
  components: {
    Article: {
      props: { title: prop.string(), subtitle: prop.string() },
      children: true,
    },
    SectionBox: { props: { tone: prop.enum(sectionTones) }, children: true },
    Heading: { props: { size: prop.enum(headingSizes) }, children: true },
    Body: { props: { tone: prop.enum(bodyTones) }, children: true },
    Badge: { props: { tone: prop.enum(badgeTones) }, children: true },
  },
})

type SiteMark = { "data-edit-site"?: string }
type GuestContent = SiteMark & { children?: ReactNode }

function guestText(children: ReactNode) {
  return typeof children === "string" ? (
    <BrandText>{children}</BrandText>
  ) : (
    children
  )
}

const components = {
  Article({
    title,
    subtitle,
    children,
    ...mark
  }: GuestContent & { title: string; subtitle: string }) {
    return (
      <article
        {...mark}
        aria-label={title}
        className={`${panel} wrap-anywhere`}
      >
        <header className="border-b border-rule px-3 py-4 sm:px-4">
          <h5 className="text-xl leading-tight font-semibold tracking-tight">
            <BrandText>{title}</BrandText>
          </h5>
          <p className="mt-1 text-sm text-muted">
            <BrandText>{subtitle}</BrandText>
          </p>
        </header>
        <div className="grid gap-3 p-3 sm:p-4">{children}</div>
      </article>
    )
  },
  SectionBox({
    tone,
    children,
    ...mark
  }: GuestContent & { tone: (typeof sectionTones)[number] }) {
    return (
      <section
        {...mark}
        data-tone={tone}
        className="grid gap-1.5 border border-transparent bg-face p-3 data-[tone=accent]:border-accent data-[tone=accent]:bg-brand/15 data-[tone=bordered]:border-ink/60 data-[tone=bordered]:bg-paper"
      >
        {children}
      </section>
    )
  },
  Heading({
    size,
    children,
    ...mark
  }: GuestContent & { size: (typeof headingSizes)[number] }) {
    return (
      <h6
        {...mark}
        data-size={size}
        className="text-base leading-snug font-semibold tracking-tight data-[size=lg]:text-xl data-[size=sm]:text-sm"
      >
        {guestText(children)}
      </h6>
    )
  },
  Body({
    tone,
    children,
    ...mark
  }: GuestContent & { tone: (typeof bodyTones)[number] }) {
    return (
      <p
        {...mark}
        data-tone={tone}
        className="text-sm leading-snug data-[tone=muted]:text-muted"
      >
        {guestText(children)}
      </p>
    )
  },
  Badge({
    tone,
    children,
    ...mark
  }: GuestContent & { tone: (typeof badgeTones)[number] }) {
    return (
      <span
        {...mark}
        data-tone={tone}
        className="mb-1 w-fit max-w-full border border-rule bg-paper px-1.5 py-0.5 text-xs font-medium data-[tone=accent]:border-brand-edge data-[tone=accent]:bg-brand data-[tone=accent]:text-brand-ink"
      >
        {guestText(children)}
      </span>
    )
  },
} satisfies CatalogRegistry<typeof catalog>

type File = "page" | typeof sectionModule
type Site = {
  position: JsxElementSpan
  node: Exclude<ValidatedTreeNode, string | null>
}
type Target = { position: SourceSpan; element: JsxElement; file: File }

function fileOf(position: SourceSpan): File {
  return position.module === sectionModule ? sectionModule : "page"
}

function compilePreview(
  sources: Record<File, string>,
  elements = {
    page: jsxElements(sources.page, { jsx: true }),
    [sectionModule]: jsxElements(sources[sectionModule], { jsx: true }),
  }
) {
  const view = compileTsxView(sources.page, {
    catalog,
    modules: { [sectionModule]: sources[sectionModule] },
    jsxCallSites: true,
  })
  if (view.initialState !== undefined) {
    throw new Error("Expected a stateless article.")
  }
  const sites = new Map<string, Site>()
  const tree = view.render()

  function markTree(node: ValidatedTreeNode, rendered: ReactNode): ReactNode {
    if (
      !node ||
      typeof node === "string" ||
      !isValidElement<GuestContent>(rendered)
    ) {
      return rendered
    }
    const position = view.sourceOf(node)
    const mark: SiteMark = {}
    if (position) {
      const id = sites.size.toString(36)
      sites.set(id, { position, node })
      mark["data-edit-site"] = id
    }
    const { children } = rendered.props
    if (Array.isArray(children)) {
      return cloneElement(
        rendered,
        mark,
        node.children.map((child, index) => markTree(child, children[index]))
      )
    }
    return cloneElement(
      rendered,
      mark,
      markTree(node.children[0] ?? null, children)
    )
  }

  return {
    sources,
    elements,
    sites,
    preview: markTree(tree, renderTree(tree, components)),
  }
}

type Revision = ReturnType<typeof compilePreview>

function sameSpan(a: SourceSpan, b: SourceSpan) {
  return a.module === b.module && a.line === b.line && a.column === b.column
}

function callStack(position: JsxElementSpan): SourceSpan[] {
  return [...(position.callSites ?? [])].reverse().concat(position)
}

function matchesTarget(span: JsxElementSpan, target: SourceSpan) {
  return (
    sameSpan(span, target) ||
    span.callSites?.some((site) => sameSpan(site, target))
  )
}

function literalText(element: JsxElement) {
  const children = element.literalChildren
  return children.length === 1 && typeof children[0].value === "string"
    ? { literal: children[0], value: children[0].value }
    : undefined
}

function inspectSite(revision: Revision, id: string, preferred?: SourceSpan) {
  const site = revision.sites.get(id)
  if (!site) {
    return
  }
  const targets: Target[] = []
  for (const position of callStack(site.position)) {
    const file = fileOf(position)
    const element = revision.elements[file].find(
      ({ line, column }) => line === position.line && column === position.column
    )
    if (!element) {
      return
    }
    targets.push({ position, element, file })
  }
  const preferredIndex = preferred
    ? targets.findIndex(({ position }) => sameSpan(position, preferred))
    : -1
  return {
    id,
    targets,
    layer: Math.max(0, preferredIndex),
  }
}

type Inspection = NonNullable<ReturnType<typeof inspectSite>>

function initialInspection(revision: Revision) {
  const section = [...revision.sites].find(
    ([, site]) => site.node.type === "SectionBox"
  )
  if (section) {
    const selection = inspectSite(revision, section[0])
    if (selection) {
      return selection
    }
  }
  for (const id of revision.sites.keys()) {
    const selection = inspectSite(revision, id)
    if (selection) {
      return selection
    }
  }
  return null
}

function rebaseInspection(
  revision: Revision,
  inspection: Inspection,
  file: File,
  edit: JsxEdit
) {
  const positions = inspection.targets.map(
    ({ position, element, file: targetFile }) => {
      if (targetFile !== file) {
        return position
      }
      const updated = edit.elementOf(element)
      return (
        updated && {
          line: updated.line,
          column: updated.column,
          module: position.module,
        }
      )
    }
  )
  const preferred = positions[inspection.layer]
  const sites = [...revision.sites]
  let match = sites.find(([, site]) => {
    const stack = callStack(site.position)
    return (
      stack.length === positions.length &&
      stack.every((point, index) => {
        const previous = positions[index]
        return previous && sameSpan(point, previous)
      })
    )
  })
  // A conditional child can disappear while its caller still renders.
  for (const caller of positions.slice(0, -1).reverse()) {
    if (!match && caller) {
      match = sites.find(([, site]) => matchesTarget(site.position, caller))
    }
  }
  match ??=
    preferred &&
    sites.find(([, site]) => matchesTarget(site.position, preferred))
  return (
    (match && inspectSite(revision, match[0], preferred)) ??
    initialInspection(revision)
  )
}

const siteSelector = "[data-edit-site]"

function markedElement(target: EventTarget | null) {
  return target instanceof Element
    ? target.closest<HTMLElement>(siteSelector)
    : null
}

const toggleControl = `${control} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent aria-pressed:border-accent aria-pressed:bg-brand aria-pressed:text-brand-ink`
const enumProps: Record<string, readonly string[]> = {
  "SectionBox.tone": sectionTones,
  "Heading.size": headingSizes,
  "Body.tone": bodyTones,
  "Badge.tone": badgeTones,
}

function TextEdit({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <Field name={label} className="grid min-w-0 gap-1">
      <FieldLabel className="text-xs font-medium">{label}</FieldLabel>
      <Input
        type="text"
        maxLength={140}
        value={value}
        onValueChange={onChange}
        className="min-h-9 w-full min-w-0 border border-ink/60 bg-paper px-2 text-sm caret-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
      />
    </Field>
  )
}

function EditControls({
  target: { element },
  pageFile,
  edit,
}: {
  target: Target
  pageFile: string
  edit: (update: () => JsxEdit) => void
}) {
  const text = literalText(element)
  const dynamicProp =
    element.name === "Heading"
      ? "title"
      : element.name === "Body"
        ? "summary"
        : null
  const pinned = element.attributes.some(
    (attr) =>
      attr.key === "pinned" && attr.kind === "literal" && attr.value === true
  )

  return (
    <div className="grid gap-3">
      {element.attributes.map((attr) => {
        if (attr.kind !== "literal" || typeof attr.value !== "string") {
          return null
        }
        const label = attr.key.charAt(0).toUpperCase() + attr.key.slice(1)
        const options = enumProps[`${element.name}.${attr.key}`]
        return options ? (
          <fieldset key={attr.key} className="min-w-0">
            <legend className="mb-1 text-xs font-medium">
              <span className="inline-flex items-center gap-1.5">
                {label}
                {attr.key === "tone" && (
                  <Link aria-hidden="true" className="size-3.5 text-muted" />
                )}
              </span>
            </legend>
            <div className="flex flex-wrap gap-1">
              {options.map((option) => (
                <Toggle
                  key={option}
                  className={`${toggleControl} px-2`}
                  pressed={attr.value === option}
                  onPressedChange={(pressed) => {
                    if (pressed) {
                      edit(() => setLiteralProp(element, attr.key, option))
                    }
                  }}
                >
                  {option}
                </Toggle>
              ))}
            </div>
          </fieldset>
        ) : (
          <TextEdit
            key={attr.key}
            label={label}
            value={attr.value}
            onChange={(value) =>
              edit(() => setLiteralProp(element, attr.key, value))
            }
          />
        )
      })}
      {element.name === "Section" && (
        <label className="inline-flex min-h-9 w-fit cursor-pointer items-center gap-2 text-xs font-medium">
          Pinned
          <Switch
            checked={pinned}
            onCheckedChange={(checked) =>
              edit(() =>
                setLiteralProp(element, "pinned", checked ? true : undefined)
              )
            }
            className="h-5 w-9 rounded-full border-ink/60 bg-paper data-checked:border-accent data-checked:bg-brand"
          >
            <SwitchThumb className="size-3.5 rounded-full bg-muted data-checked:bg-brand-ink" />
          </Switch>
        </label>
      )}
      {text && (
        <TextEdit
          label="Text"
          value={text.value}
          onChange={(value) => edit(() => replaceLiteral(text.literal, value))}
        />
      )}
      {dynamicProp && (
        <p className="text-xs leading-relaxed text-muted">
          Copy comes from <code>{dynamicProp}</code> on{" "}
          <code>{"<Section>"}</code> in <code>{pageFile}</code>. Select Page
          usage to edit it.
        </p>
      )}
    </div>
  )
}

function SourceLines({
  source,
  active,
}: {
  source: string
  active?: JsxElement
}) {
  const ranges = syntaxLines(source)
  return (
    <ol className="m-0 list-none py-3 font-mono text-xs leading-5">
      {source.split("\n").map((line, index) => {
        const highlighted =
          active && index + 1 >= active.line && index + 1 <= active.endLine
        return (
          <li
            key={index}
            data-active-line={highlighted || undefined}
            className={`flex min-h-5 gap-3 px-4 sm:px-6 ${highlighted ? "bg-brand/15" : ""}`}
          >
            <span
              aria-hidden="true"
              className={`w-4 shrink-0 text-right ${highlighted ? "font-bold text-brand" : "text-[#a2a9b8]"}`}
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
  "flex h-auto min-w-0 flex-1 cursor-pointer flex-col items-start gap-0.5 border-b-2 border-transparent px-4 py-2.5 text-left text-xs text-[#c2c7d4] hover:text-white focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand data-selected:border-brand data-selected:text-brand sm:flex-none sm:px-6"
const previewStyle =
  "canvas-dots min-w-0 bg-paper p-4 data-inspecting:cursor-crosshair sm:p-5 [&_[data-edit-inspected]]:outline-2 [&_[data-edit-inspected]]:outline-offset-2 [&_[data-edit-inspected]]:outline-accent [&_[data-edit-instance]]:outline-[1.5px] [&_[data-edit-instance]]:outline-dashed [&_[data-edit-instance]]:outline-offset-2 [&_[data-edit-instance]]:outline-accent [&_[data-edit-hovered]:not([data-edit-inspected],[data-edit-instance])]:outline [&_[data-edit-hovered]:not([data-edit-inspected],[data-edit-instance])]:outline-offset-2 [&_[data-edit-hovered]:not([data-edit-inspected],[data-edit-instance])]:outline-accent/65"

function HybridEditDemo({ example }: { example: LabExample }) {
  const [revision, setRevision] = useState(() =>
    compilePreview({
      page: example.source,
      [sectionModule]: sectionModuleSource,
    })
  )
  const [inspection, setInspection] = useState(() =>
    initialInspection(revision)
  )
  const [inspect, setInspect] = useState(true)
  const [file, setFile] = useState<string | null>("page")
  const [matchedCount, setMatchedCount] = useState(1)
  const [change, setChange] = useState<{
    file: File
    element: JsxElement
    ms: number
    instances: number
  } | null>(null)
  const [issue, setIssue] = useState("")
  const preview = useRef<HTMLDivElement>(null)
  const hovered = useRef<HTMLElement | null>(null)
  const lastActivatedSite = useRef<string | null>(null)
  const active = inspection?.targets[inspection.layer]
  const sourceHighlight = inspect ? active : change
  const fileName = (file: File) => (file === "page" ? example.file : file)

  useLayoutEffect(() => {
    const container = preview.current
    if (!inspect || !container || !active) {
      return
    }
    const nodes = [...container.querySelectorAll<HTMLElement>(siteSelector)]
    const selected = nodes.find(
      (node) => node.dataset.editSite === inspection?.id
    )
    const matches: HTMLElement[] = []
    for (const node of nodes) {
      node.tabIndex = 0
      const site = revision.sites.get(node.dataset.editSite ?? "")
      if (
        site &&
        matchesTarget(site.position, active.position) &&
        !matches.some((ancestor) => ancestor.contains(node))
      ) {
        matches.push(node)
      }
    }
    const primary =
      matches.find((node) => selected && node.contains(selected)) ?? matches[0]
    for (const node of matches) {
      node.setAttribute(
        node === primary ? "data-edit-inspected" : "data-edit-instance",
        ""
      )
    }
    setMatchedCount(matches.length)
    return () => {
      for (const node of nodes) {
        node.removeAttribute("tabindex")
      }
      for (const node of matches) {
        node.removeAttribute(
          node === primary ? "data-edit-inspected" : "data-edit-instance"
        )
      }
    }
  }, [active, inspect, inspection?.id, revision])

  useLayoutEffect(
    () => () => {
      hovered.current?.removeAttribute("data-edit-hovered")
      hovered.current = null
    },
    [inspect, revision]
  )

  function hover(node: HTMLElement | null) {
    if (node !== hovered.current) {
      hovered.current?.removeAttribute("data-edit-hovered")
      node?.setAttribute("data-edit-hovered", "")
      hovered.current = node
    }
  }

  function select(selection: Inspection | null) {
    lastActivatedSite.current = null
    setInspection(selection)
    if (selection) {
      setFile(selection.targets[selection.layer]!.file)
    }
  }

  function selectElement(target: EventTarget | null) {
    const id = markedElement(target)?.dataset.editSite
    if (id === undefined) {
      return
    }
    const selection = inspectSite(revision, id)
    if (!selection) {
      return
    }
    if (lastActivatedSite.current === id) {
      selection.layer = Math.min(
        (inspection?.layer ?? 0) + 1,
        selection.targets.length - 1
      )
    }
    select(selection)
    lastActivatedSite.current = id
  }

  function edit(update: () => JsxEdit) {
    if (!active || !inspection) {
      return
    }
    try {
      const start = performance.now()
      const edit = update()
      const element = edit.elementOf(active.element)
      if (!element) {
        throw new Error("Expected the edited element to survive.")
      }
      const next = compilePreview(
        { ...revision.sources, [active.file]: edit.source },
        { ...revision.elements, [active.file]: edit.elements }
      )
      const selection = rebaseInspection(next, inspection, active.file, edit)
      const position = {
        line: element.line,
        column: element.column,
        module: active.position.module,
      }
      const instances = [...next.sites.values()].filter((site) =>
        sameSpan(site.position, position)
      ).length
      setRevision(next)
      select(selection)
      setChange({
        file: active.file,
        element,
        ms: performance.now() - start,
        instances,
      })
      setIssue("")
    } catch {
      setIssue(
        "Couldn’t apply this edit. Try a different value or reset the example."
      )
    }
  }

  function runSource(file: File, source: string) {
    try {
      const next = compilePreview({ ...revision.sources, [file]: source })
      setRevision(next)
      setInspection(initialInspection(next))
      lastActivatedSite.current = null
      setChange(null)
      setIssue("")
      return true
    } catch (error) {
      setIssue(error instanceof Error ? error.message : String(error))
      return false
    }
  }

  function reset() {
    const next = compilePreview({
      page: example.source,
      [sectionModule]: sectionModuleSource,
    })
    setRevision(next)
    select(initialInspection(next))
    setInspect(true)
    setChange(null)
    setIssue("")
  }

  return (
    <div>
      <div className="grid items-stretch @min-[46rem]/example:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] @min-[64rem]/example:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,0.9fr)]">
        <Tabs
          role="region"
          aria-label="Live TSX source"
          value={file}
          onValueChange={setFile}
          className="flex min-w-0 flex-col bg-[#1d2027] text-[#eceef4] @min-[46rem]/example:row-span-2 @min-[64rem]/example:row-span-1"
        >
          <TabsList
            aria-label="Guest source"
            className="flex border-b border-white/15"
          >
            {(["page", sectionModule] as const).map((id) => (
              <TabsTab key={id} value={id} className={sourceTab}>
                <code>{fileName(id)}</code>
                <span className="text-[#c2c7d4]">
                  {id === "page" ? "Page" : "Shared module"}
                </span>
              </TabsTab>
            ))}
          </TabsList>
          {(["page", sectionModule] as const).map((id) => (
            <TabsPanel
              key={id}
              value={id}
              className="min-h-48 flex-1 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
            >
              <GuestSourceEditor
                file={fileName(id)}
                source={revision.sources[id]}
                original={id === "page" ? example.source : sectionModuleSource}
                onRun={(source) => runSource(id, source)}
              >
                <SourceLines
                  source={revision.sources[id]}
                  active={
                    sourceHighlight?.file === id
                      ? sourceHighlight.element
                      : undefined
                  }
                />
              </GuestSourceEditor>
            </TabsPanel>
          ))}
        </Tabs>
        <div
          ref={preview}
          role="region"
          aria-label="Guest output"
          data-inspecting={inspect ? "" : undefined}
          className={`${previewStyle} border-t border-rule @min-[46rem]/example:border-t-0 @min-[46rem]/example:border-l`}
          onClick={inspect ? (event) => selectElement(event.target) : undefined}
          onPointerMove={
            inspect ? (event) => hover(markedElement(event.target)) : undefined
          }
          onPointerLeave={inspect ? () => hover(null) : undefined}
          onKeyDown={
            inspect
              ? (event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault()
                    if (!event.repeat) {
                      selectElement(event.target)
                    }
                  }
                }
              : undefined
          }
        >
          <p className="mb-3 text-sm font-semibold">Guest output</p>
          {revision.preview}
        </div>
        <aside
          aria-label="Host inspector"
          className="min-w-0 border-t border-rule bg-face p-4 sm:p-5 @min-[46rem]/example:border-l @min-[64rem]/example:border-t-0"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h5 className="text-sm font-semibold">Host inspector</h5>
            <div className="flex gap-1">
              <Toggle
                className={toggleControl}
                pressed={inspect}
                onPressedChange={(pressed) => {
                  lastActivatedSite.current = null
                  setInspect(pressed)
                }}
              >
                Inspect
              </Toggle>
              <RestartButton label="Reset" onClick={reset} />
            </div>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-muted">
            <BrandText>{example.prompt}</BrandText>
          </p>
          {inspection && (
            <nav aria-label="Call stack" className="mt-4 grid gap-1.5">
              {inspection.targets.map(({ element, file, position }, layer) => (
                <Button
                  key={`${file}:${position.line}:${position.column}`}
                  aria-pressed={layer === inspection.layer}
                  className="grid min-h-11 w-full min-w-0 cursor-pointer justify-start justify-items-start gap-0.5 border border-rule bg-paper px-2.5 py-1.5 text-left text-xs hover:border-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent aria-pressed:border-accent aria-pressed:bg-brand/15"
                  onClick={() => select({ ...inspection, layer })}
                >
                  <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 font-semibold">
                    <span>
                      {file === sectionModule
                        ? "Shared module"
                        : layer < inspection.targets.length - 1
                          ? "Page usage"
                          : "Page"}
                    </span>
                    <code>{`<${element.name}>`}</code>
                  </span>
                  <code className="text-muted">
                    {fileName(file)}:{position.line}
                  </code>
                </Button>
              ))}
            </nav>
          )}
          <p className="mt-2 text-xs leading-relaxed text-muted">
            {inspect && active ? (
              <>
                {matchedCount} {matchedCount === 1 ? "component" : "components"}{" "}
                highlighted · edits <code>{fileName(active.file)}</code>
                {matchedCount > 1 && " (all instances)"}
              </>
            ) : inspect ? (
              "No component is available to inspect."
            ) : (
              "Preview inspection is off."
            )}
          </p>
          {active && (
            <div className="mt-3 border-t border-rule pt-3">
              <EditControls
                target={active}
                pageFile={example.file}
                edit={edit}
              />
            </div>
          )}
        </aside>
      </div>
      <p
        role="status"
        className="border-t border-rule px-4 py-3 text-xs leading-relaxed text-muted sm:px-6"
      >
        {issue ||
          (change ? (
            <>
              Updated <code>{`<${change.element.name}>`}</code> in{" "}
              <code>{fileName(change.file)}</code> (line {change.element.line})
              in {duration(change.ms)} · 0 LLM calls ·{" "}
              {change.file === "page" ? (
                <>
                  <code>{sectionModule}</code> untouched
                </>
              ) : (
                `${change.instances} ${change.instances === 1 ? "instance" : "instances"} updated`
              )}
            </>
          ) : (
            "0 LLM calls"
          ))}
      </p>
    </div>
  )
}

export { HybridEditDemo }
