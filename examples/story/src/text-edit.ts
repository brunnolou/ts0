import { replaceLiteral } from "@ts0/core/source"

import { literalText } from "@ts0/ai/react"
import { elementAt } from "./story-elements"
import type { StoryFiles } from "./story"

type TextEdit = {
  // The revision the edit started on. A newer revision discards it.
  readonly revision: number
  readonly module?: string
  // The opening tag of the edited element.
  readonly line: number
  readonly column: number
  readonly before: string
  readonly after: string
}

// The literal that wrote an element's text is its only text child with that
// value. Text that a component receives as a prop is not edited in place.
function replaceText(snapshot: StoryFiles, edit: TextEdit) {
  const literal = literalText(elementAt(snapshot, edit))
  return literal && literal.value === edit.before
    ? replaceLiteral(literal, edit.after)
    : undefined
}

export { replaceText }
export type { TextEdit }
