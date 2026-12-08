import {
  jsxElements,
  removeElement,
  renameElement,
  replaceElement,
  replaceLiteral,
  setLiteralProp,
} from "@ts0/core/source"
import type { JsxEdit, JsxElement } from "@ts0/core/source"
import { literalText, sourceLines } from "./story-elements"

type ElementAction =
  | {
      action: "set_prop"
      prop: string
      value: string | number | boolean | null
    }
  | { action: "remove_prop"; prop: string }
  | { action: "set_text"; text: string }
  | { action: "rename"; tag: string }
  | { action: "replace"; jsx: string }
  | { action: "remove" }

type ElementEdit = { line: number; column?: number } & ElementAction

type ElementEditInput = {
  line: number
  column?: number
  action: ElementAction["action"]
  prop?: string
  value?: string | number | boolean | null
  text?: string
  tag?: string
  jsx?: string
}

type ReadSliceInput = {
  offset?: number
  limit?: number
  declaration?: string
}

type SourceDiagnostic = { ok: false; code: string; message: string }

const topLevelDeclaration =
  /^(?:export\s+)?(?:(?:async\s+)?function(?:\s*\*\s*|\s+)|(?:const|let|var|type)\s+)([A-Za-z_$][\w$]*)/
const defaultSliceLimit = 120

function declarationRanges(lines: readonly string[]) {
  const starts = lines.flatMap((line, index) => {
    const name = topLevelDeclaration.exec(line)?.[1]
    return name === undefined ? [] : [{ name, startLine: index + 1 }]
  })
  return starts.map(({ name, startLine }, index) => {
    let endLine = (starts[index + 1]?.startLine ?? lines.length + 1) - 1
    while (
      endLine > startLine &&
      /^(?:\s*\/\/|\s*$)/.test(lines[endLine - 1])
    ) {
      endLine--
    }
    return { name, startLine, endLine }
  })
}

function listDeclarations(source: string) {
  return declarationRanges(sourceLines(source))
}

function declarationAtLine(
  declarations: ReturnType<typeof listDeclarations>,
  line: number
) {
  return declarations.find(
    ({ startLine, endLine }) => startLine <= line && line <= endLine
  )?.name
}

function numberLines(lines: readonly string[], startLine = 1) {
  return lines.map((line, index) => `${startLine + index}| ${line}`).join("\n")
}

function diagnostic(code: string, message: string): SourceDiagnostic {
  return { ok: false, code, message }
}

function readSourceSlice(source: string, input: ReadSliceInput = {}) {
  const lines = sourceLines(source)
  const totalLines = lines.length
  const ranges = declarationRanges(lines)
  const declarations = ranges.map(
    ({ name, startLine, endLine }) => `${name}:${startLine}-${endLine}`
  )
  const { offset, limit, declaration } = input
  if (
    declaration !== undefined &&
    (offset !== undefined || limit !== undefined)
  ) {
    return diagnostic("INVALID_TOOL_INPUT", "Pass declaration or offset/limit.")
  }
  const range = ranges.find(({ name }) => name === declaration)
  if (declaration !== undefined && !range) {
    return diagnostic(
      "DECLARATION_NOT_FOUND",
      `No top-level declaration named "${declaration}". Available declarations: ${declarations.join(", ") || "none"}.`
    )
  }
  const startLine = range?.startLine ?? offset ?? 1
  if (
    !Number.isSafeInteger(startLine) ||
    startLine < 1 ||
    startLine > totalLines ||
    (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1))
  ) {
    return diagnostic(
      "INVALID_TOOL_INPUT",
      `Use a positive offset within the source's ${totalLines} lines and a positive limit.`
    )
  }
  const full =
    declaration === undefined && offset === undefined && limit === undefined
  const endLine =
    range?.endLine ??
    (full
      ? totalLines
      : Math.min(totalLines, startLine + (limit ?? defaultSliceLimit) - 1))
  return {
    ok: true as const,
    full,
    content: numberLines(lines.slice(startLine - 1, endLine), startLine),
    startLine,
    endLine,
    totalLines,
    declarations,
  }
}

function singleTextChild(
  source: string,
  elements: readonly JsxElement[],
  index: number
) {
  const element = elements[index]
  const literal = literalText(element)
  if (
    !element ||
    !literal ||
    (elements[index + 1]?.start ?? element.end) < element.end
  ) {
    return undefined
  }
  const opening = source.slice(element.start, literal.start).trimEnd()
  const closing = source.lastIndexOf("</", element.end - 1)
  // Other expressions end in }, and unnamed JSX fragments can end in </>.
  if (
    !opening.endsWith(">") ||
    /<\/?\s*>$/.test(opening) ||
    closing < literal.end ||
    source.slice(literal.end, closing).trim() !== ""
  ) {
    return undefined
  }
  return literal
}

function canSetElementText(
  source: string,
  elements: readonly JsxElement[],
  index: number
) {
  return singleTextChild(source, elements, index) !== undefined
}

function parseElementEdit(
  input: ElementEditInput
): { ok: true; edit: ElementEdit } | SourceDiagnostic {
  const { line, column, action, ...fields } = input
  const allowed: Record<ElementAction["action"], readonly string[]> = {
    set_prop: ["prop", "value"],
    remove_prop: ["prop"],
    set_text: ["text"],
    rename: ["tag"],
    replace: ["jsx"],
    remove: [],
  }
  const keys = allowed[action]
  if (
    !keys ||
    Object.entries(fields).some(
      ([key, value]) => value !== undefined && !keys.includes(key)
    )
  ) {
    return diagnostic("INVALID_TOOL_INPUT", `Unexpected fields for ${action}.`)
  }
  const { prop, value, text, tag, jsx } = fields
  const at = { line, column }
  switch (action) {
    case "set_prop":
      if (prop && value !== undefined) {
        return { ok: true, edit: { ...at, action, prop, value } }
      }
      break
    case "remove_prop":
      if (prop) {
        return { ok: true, edit: { ...at, action, prop } }
      }
      break
    case "set_text":
      if (text !== undefined) {
        return { ok: true, edit: { ...at, action, text } }
      }
      break
    case "rename":
      if (tag) {
        return { ok: true, edit: { ...at, action, tag } }
      }
      break
    case "replace":
      if (jsx) {
        return { ok: true, edit: { ...at, action, jsx } }
      }
      break
    case "remove":
      return { ok: true, edit: { ...at, action } }
  }
  return diagnostic(
    "INVALID_TOOL_INPUT",
    `${action} requires ${keys.join(" and ")}.`
  )
}

function applyElementEdit(
  source: string,
  { line, column, ...action }: ElementEdit,
  elements = jsxElements(source, { jsx: true })
): { ok: true; edit: JsxEdit } | SourceDiagnostic {
  const onLine = elements.filter((element) => element.line === line)
  if (column === undefined && onLine.length > 1) {
    return diagnostic(
      "ELEMENT_AMBIGUOUS",
      `Multiple elements start on line ${line} at columns ${onLine.map((element) => element.column).join(", ")}. Pass column to pick one.`
    )
  }
  const element = onLine.find(
    (element) => column === undefined || element.column === column
  )
  if (!element) {
    const point =
      column === undefined ? `line ${line}` : `line ${line}, column ${column}`
    return diagnostic("ELEMENT_NOT_FOUND", `No JSX element starts at ${point}.`)
  }
  switch (action.action) {
    case "set_prop":
      return {
        ok: true,
        edit: setLiteralProp(element, action.prop, action.value),
      }
    case "remove_prop":
      if (
        !element.propEditsBlocked &&
        !element.attributes.some(({ key }) => key === action.prop)
      ) {
        return diagnostic(
          "PROP_NOT_FOUND",
          `<${element.name}> has no "${action.prop}" prop.`
        )
      }
      return { ok: true, edit: setLiteralProp(element, action.prop, undefined) }
    case "set_text": {
      const literal = singleTextChild(
        source,
        elements,
        elements.indexOf(element)
      )
      if (!literal) {
        return diagnostic(
          "TEXT_NOT_LITERAL",
          `<${element.name}> needs a single literal string child for set_text.`
        )
      }
      return { ok: true, edit: replaceLiteral(literal, action.text) }
    }
    case "rename":
      return { ok: true, edit: renameElement(element, action.tag) }
    case "replace":
      return { ok: true, edit: replaceElement(element, action.jsx) }
    case "remove":
      return { ok: true, edit: removeElement(element) }
  }
}

export {
  applyElementEdit,
  canSetElementText,
  declarationAtLine,
  listDeclarations,
  numberLines,
  parseElementEdit,
  readSourceSlice,
}
export type { ElementEdit }
