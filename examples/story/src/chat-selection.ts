import type { FileUIPart, UIMessage } from "ai"
import { sourceAt } from "./story"
import type { StorySnapshot } from "./story"
import { fileElements, sourceLines } from "./story-elements"
import type { InspectionTarget } from "./story-elements"
import {
  canSetElementText,
  declarationAtLine,
  listDeclarations,
  numberLines,
} from "./story-source"

type StorySelection = {
  readonly revision: number
  readonly line: number
  readonly text: string
  readonly declaration?: string
  readonly module?: string
  readonly context: string
}

const snippetLines = 30
const snippetChars = 1500

function describeTarget(snapshot: StorySnapshot, target: InspectionTarget) {
  const {
    element,
    position: { module },
  } = target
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
  const source = sourceAt(snapshot, module)!
  const elements = fileElements(snapshot, module)!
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
    ? `\nSnippet truncated. Call read_story(${JSON.stringify({
        offset: nextOffset,
        limit: remainingLines,
        module,
      })}) for the rest of the element.`
    : ""
  const props = attributes.map(({ key, kind }) => `${key} (${kind})`).join(", ")
  const capabilities = [
    `canRemove: ${removeBlocked === undefined}`,
    `canSetText: ${canSetElementText(source, elements, elements.indexOf(element))}`,
    propEditsBlocked
      ? `propEditsBlocked: ${propEditsBlocked}`
      : `props: ${props.slice(0, 300) || "none"}${props.length > 300 ? "…" : ""}`,
  ].join(", ")
  return {
    label,
    location,
    details: capabilities + "\n" + shown + hint,
    line,
    text: lines.join("\n"),
    declaration,
    module,
  }
}

function storySelection(
  snapshot: StorySnapshot,
  active: InspectionTarget,
  revision: number,
  related?: InspectionTarget
): StorySelection {
  const { label, location, details, ...selection } = describeTarget(
    snapshot,
    active
  )
  const other = related && describeTarget(snapshot, related)
  const promoted = active.usage && related && !related.usage && other
  const guidance =
    "Use edit_element or edit_story directly when the snippet covers the change."
  const context = promoted
    ? [
        `Clicked <${related.element.name}> at ${promoted.location}, rendered by usage <${active.element.name}> at ${location}.`,
        guidance,
        `Usage ${label} (use this for instance-specific changes)`,
        details,
        `Clicked element ${promoted.label} (use this for shared changes to every <${active.element.name}>)`,
        promoted.details,
      ]
    : [`Selected ${label}.`, guidance, details]
  if (other && !promoted) {
    context.push(`Enclosing usage ${other.label}.`, other.details)
  }
  return { ...selection, revision, context: context.join("\n") }
}

function selectionLabel({ line, declaration, module }: StorySelection) {
  const location = module === undefined ? `Line ${line}` : `${module}:${line}`
  return declaration ? `${location} in ${declaration}` : location
}

// The parts of a user message: the image, the request, then the selection.
function userParts(
  text: string,
  attachment?: FileUIPart | null,
  selection?: StorySelection
): UIMessage["parts"] {
  return [
    ...(attachment ? [attachment] : []),
    { type: "text", text },
    ...(selection ? [{ type: "text" as const, text: selection.context }] : []),
  ]
}

export { selectionLabel, storySelection, userParts }
export type { StorySelection }
