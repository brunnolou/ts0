import { jsxLiterals, replaceLiteral } from "@ts0/core/source"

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
function replaceText(source: string, edit: TextEdit) {
  const { line, column, before, after } = edit
  const own = jsxLiterals(source, { jsx: true }).filter(
    ({ kind, element, value }) =>
      kind === "child" &&
      value === before &&
      element.line === line &&
      element.column === column
  )
  return own.length === 1 ? replaceLiteral(own[0]!, after) : undefined
}

export { replaceText }
export type { TextEdit }
