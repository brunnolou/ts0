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
  const lines = sourceLines(jsx).slice(0, snippetLines)
  const numbered = numberLines(lines, line)
  const truncated =
    end - start > jsx.length ||
    element.endLine - line >= snippetLines ||
    numbered.length > snippetChars
  const hint = truncated
    ? `\nSnippet truncated. Call read_story(${JSON.stringify({
        offset: line,
        limit: Math.min(element.endLine - line + 1, snippetLines),
        module,
      })}) for more source.`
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
    details: capabilities + "\n" + numbered.slice(0, snippetChars) + hint,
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
  const { label, details, ...selection } = describeTarget(snapshot, active)
  const context = [
    `Selected ${label}.`,
    "Use edit_element or edit_story directly when the snippet covers the change.",
    details,
  ]
  if (related) {
    const other = describeTarget(snapshot, related)
    context.push(
      `Related ${related.usage ? "usage" : "definition"} ${other.label}.`,
      other.details,
      "Use the usage for instance-specific edits and the definition for shared edits."
    )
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
