import { jsxElements } from "@ts0/core/source"
import type { JsxElement } from "@ts0/core/source"
import type { JsxElementSpan } from "@ts0/react"
import {
  canSetElementText,
  declarationAtLine,
  listDeclarations,
  numberLines,
  ownModule,
  sourceLines,
} from "./source-tools.js"
import type { ViewToolNames } from "./view-tool-schemas.js"

type SelectionTarget = {
  readonly position: JsxElementSpan
  readonly usage?: boolean
}

type SelectionOptions = {
  readonly source: string
  readonly modules?: Readonly<Record<string, string>>
  readonly target: SelectionTarget
  readonly related?: SelectionTarget | null
  readonly toolNames?: ViewToolNames
  readonly elementsOf?: (module?: string) => readonly JsxElement[] | undefined
}

const snippetLines = 30
const snippetChars = 1500

function describeTarget(
  options: SelectionOptions,
  { position }: SelectionTarget
) {
  const { module } = position
  const source =
    module === undefined ? options.source : ownModule(options.modules, module)
  if (source === undefined) {
    return
  }
  const elements =
    options.elementsOf?.(module) ?? jsxElements(source, { jsx: true })
  const index = elements.findIndex(
    ({ line, column }) => line === position.line && column === position.column
  )
  const element = elements[index]
  if (!element) {
    return
  }
  const {
    line,
    column,
    name,
    start,
    end,
    attributes,
    propEditsBlocked,
    removeBlocked,
  } = element
  const declaration = declarationAtLine(listDeclarations(source), line)
  const location =
    `line ${line}, column ${column}` +
    (declaration ? ` in ${declaration}` : "") +
    (module === undefined ? "" : ` (module ${JSON.stringify(module)})`)
  const label = `<${name}> at ${location}`
  const jsx = source.slice(start, Math.min(end, start + snippetChars))
  const jsxLines = sourceLines(jsx)
  const lines = jsxLines.slice(0, snippetLines)
  const numbered = numberLines(lines, line)
  const shown = numbered.slice(0, snippetChars)
  const lastLineIncomplete =
    numbered.length > snippetChars ||
    (end - start > jsx.length && jsxLines.length <= snippetLines)
  const truncated =
    lastLineIncomplete || element.endLine - line + 1 > lines.length
  const shownLineCount = sourceLines(shown).length
  // Re-read from a line cut mid-text, or start right after complete shown lines.
  const nextOffset = lastLineIncomplete
    ? line + shownLineCount - 1
    : line + lines.length
  const remainingLines = Math.max(1, element.endLine - nextOffset + 1)
  const hint = truncated
    ? `\nSnippet truncated. Call ${options.toolNames?.read_view ?? "read_view"}(${JSON.stringify(
        {
          offset: nextOffset,
          limit: remainingLines,
          module,
        }
      )}) for the rest of the element.`
    : ""
  const props = attributes.map(({ key, kind }) => `${key} (${kind})`).join(", ")
  const capabilities = [
    `canRemove: ${removeBlocked === undefined}`,
    `canSetText: ${canSetElementText(source, elements, index)}`,
    propEditsBlocked
      ? `propEditsBlocked: ${propEditsBlocked}`
      : `props: ${props.slice(0, 300) || "none"}${props.length > 300 ? "…" : ""}`,
  ].join(", ")
  return {
    label,
    name,
    location,
    details: capabilities + "\n" + shown + hint,
    line,
    text: lines.join("\n"),
    declaration,
    module,
  }
}

function formatSelectionContext(options: SelectionOptions) {
  const { target: active, toolNames } = options
  const caller = active.position.callSites?.[0]
  const related =
    options.related === undefined
      ? caller && { position: caller, usage: true }
      : options.related
  const description = describeTarget(options, active)
  if (!description) {
    return
  }
  const { name, label, location, details, ...selection } = description
  const other = related && describeTarget(options, related)
  const promoted = active.usage && related && !related.usage && other
  const guidance = `Use ${toolNames?.edit_element ?? "edit_element"} or ${toolNames?.edit_view ?? "edit_view"} directly when the snippet covers the change.`
  const context = promoted
    ? [
        `Clicked <${promoted.name}> at ${promoted.location}, rendered by usage <${name}> at ${location}.`,
        guidance,
        `Usage ${label} (use this for instance-specific changes)`,
        details,
        `Clicked element ${promoted.label} (use this for shared changes to every <${name}>)`,
        promoted.details,
      ]
    : [`Selected ${label}.`, guidance, details]
  if (other && !promoted) {
    context.push(`Enclosing usage ${other.label}.`, other.details)
  }
  return { ...selection, context: context.join("\n") }
}

export { formatSelectionContext }
export type { SelectionOptions }
