import type { FileUIPart, UIMessage } from "ai"

type StorySelection = {
  readonly line: number
  readonly text: string
  // The top-level declaration that contains the line, such as a component.
  readonly declaration?: string
}

const topLevel =
  /^(?:export\s+)?(?:async\s+)?(?:function\*?|const|let|var)\s+([A-Za-z_$][\w$]*)/

// Points at the source line of an element the user picked in the report.
function storySelection(source: string, line: number): StorySelection {
  const lines = source.split("\n")
  const text = lines[line - 1]?.trim() ?? ""
  for (let index = Math.min(line, lines.length) - 1; index >= 0; index--) {
    const declaration = topLevel.exec(lines[index])?.[1]
    if (declaration !== undefined) {
      return { line, text, declaration }
    }
  }
  return { line, text }
}

function selectionLabel({ line, declaration }: StorySelection) {
  return declaration ? `Line ${line} in ${declaration}` : `Line ${line}`
}

// The model reads the same accepted source, so the context adds no new data.
function selectionText(selection: StorySelection) {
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
