import type { FileUIPart, UIMessage } from "ai"
import type { JsxElement } from "@ts0/core/source"
import { sourceLines } from "./story-elements"

type StorySelection = {
  readonly line: number
  readonly text: string
  // The top-level declaration that contains the line, such as a component.
  readonly declaration?: string
  readonly module?: string
  readonly range?: { readonly start: number; readonly end: number }
}

const topLevel =
  /^(?:export\s+)?(?:async\s+)?(?:function\*?|const|let|var)\s+([A-Za-z_$][\w$]*)/

// Points at the source line of an element the user picked in the report.
function storySelection(
  source: string,
  line: number,
  element?: JsxElement,
  module?: string
): StorySelection {
  const lines = sourceLines(source)
  const selection = {
    line,
    text: element
      ? source.slice(element.start, element.end)
      : (lines[line - 1]?.trim() ?? ""),
    ...(element && { range: { start: element.start, end: element.end } }),
    ...(module !== undefined && { module }),
  }
  for (let index = Math.min(line, lines.length) - 1; index >= 0; index--) {
    const declaration = topLevel.exec(lines[index])?.[1]
    if (declaration !== undefined) {
      return { ...selection, declaration }
    }
  }
  return selection
}

function selectionLabel({ line, declaration, module }: StorySelection) {
  const location = module === undefined ? `Line ${line}` : `${module}:${line}`
  return declaration ? `${location} in ${declaration}` : location
}

// The model reads the same accepted source, so the context adds no new data.
function selectionText(selection: StorySelection) {
  if (selection.range) {
    const { start, end } = selection.range
    const file = selection.module === undefined ? " of View.ts0.tsx" : ""
    return `The user selected JSX at ${selectionLabel(selection)}${file}, offsets ${start}..${end} (exclusive):\n${selection.text}`
  }
  return `The user selected an element in the report. ${selectionLabel(selection)} of the current source creates it:\n${selection.text}`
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
    ...(selection
      ? [{ type: "text" as const, text: selectionText(selection) }]
      : []),
  ]
}

export { selectionLabel, storySelection, userParts }
export type { StorySelection }
