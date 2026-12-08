import type { FileUIPart, UIMessage } from "ai"
import { formatSelectionContext } from "@ts0/ai/react"
import type { StorySnapshot } from "./story"
import { fileElements } from "./story-elements"
import type { InspectionTarget } from "./story-elements"
import { storyToolNames } from "./tool-definitions"

type StorySelection = {
  readonly revision: number
  readonly line: number
  readonly text: string
  readonly declaration?: string
  readonly module?: string
  readonly context: string
}

function storySelection(
  snapshot: StorySnapshot,
  active: InspectionTarget,
  revision: number,
  related?: InspectionTarget
): StorySelection {
  const selection = formatSelectionContext({
    source: snapshot.source,
    modules: snapshot.moduleSources,
    target: active,
    related: related ?? null,
    elementsOf: (module) => fileElements(snapshot, module),
    toolNames: storyToolNames,
  })
  return { ...selection!, revision }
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
