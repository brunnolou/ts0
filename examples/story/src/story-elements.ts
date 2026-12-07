import {
  jsxElementCapabilities,
  jsxElements,
  jsxLiterals,
} from "@ts0/core/source"
import type { JsxLiteral } from "@ts0/core/source"
import type { SourceSpan } from "@ts0/core"
import { sourceAt } from "./story"
import type { StoryPosition, StorySnapshot } from "./story"

const entryName = "View.ts0.tsx"
const tsx = { jsx: true } as const

// Match the line breaks counted by ts0's diagnostics and JSX positions.
function sourceLines(source: string) {
  return source.split(/\r\n|[\r\n\u2028\u2029]/)
}

function locationKey({ line, column }: SourceSpan) {
  return `${line}:${column}`
}

function inspectSource(source: string) {
  const elements = new Map(
    jsxElements(source, tsx).map((element, index) => [
      locationKey(element),
      { element, index },
    ])
  )
  const literals = new Map<string, JsxLiteral[]>()
  for (const literal of jsxLiterals(source, tsx)) {
    const key = locationKey(literal.element)
    const group = literals.get(key) ?? []
    group.push(literal)
    literals.set(key, group)
  }
  return { elements, literals }
}

function inspectTarget(
  file: ReturnType<typeof inspectSource>,
  position: SourceSpan,
  usage: boolean
) {
  const key = locationKey(position)
  const target = file.elements.get(key)
  if (target === undefined) {
    return
  }
  const { element } = target
  const capabilities = jsxElementCapabilities(element)
  const literals = file.literals.get(key) ?? []
  const children = literals.filter(({ kind }) => kind === "child")
  const text =
    children.length === 1 && typeof children[0].value === "string"
      ? children[0]
      : undefined
  const props = new Map(
    literals.flatMap((literal) =>
      literal.kind === "prop" ? [[literal.key, literal.value] as const] : []
    )
  )
  const literalProps = Object.entries(capabilities.props ?? {}).flatMap(
    ([key, kind]) => {
      // A bare attribute is classified as literal but has no value handle.
      const value = props.get(key)
      return kind === "literal"
        ? [{ key, value: value === undefined ? true : value }]
        : []
    }
  )
  return { ...target, position, usage, capabilities, text, literalProps }
}

type InspectionTarget = NonNullable<ReturnType<typeof inspectTarget>>

function inspectElement(snapshot: StorySnapshot, origin: StoryPosition) {
  const files = new Map<string | undefined, ReturnType<typeof inspectSource>>()
  const callers = origin.callSites ?? []
  const points = [...callers].reverse().concat(origin)
  const targets = points.flatMap((point, index) => {
    const source = sourceAt(snapshot, point.module)
    if (source === undefined) {
      return []
    }
    const file = files.get(point.module) ?? inspectSource(source)
    files.set(point.module, file)
    const target = inspectTarget(file, point, index < callers.length)
    return target ? [target] : []
  })
  const definition = targets.at(-1)
  if (!definition || definition.usage) {
    return
  }
  const nearest = targets.at(-2)
  const active =
    !definition.text &&
    nearest?.literalProps.some(
      ({ key, value }) =>
        value !== null && nearest.capabilities.canSetLiteralProp(key, value)
    )
      ? nearest
      : definition
  return { targets, active: targets.indexOf(active) }
}

// Literal edits and renames preserve JSX opening-tag order. Reparse only the
// changed file to keep the selection on the same tags after offsets move.
function rebaseInspection(
  targets: readonly InspectionTarget[],
  module: string | undefined,
  source: string
): StoryPosition | undefined {
  const elements = jsxElements(source, tsx)
  const points: SourceSpan[] = []
  for (const target of targets) {
    const point = target.position
    if (point.module !== module) {
      const { line, column, module } = point
      points.push({ line, column, module })
      continue
    }
    const element = elements[target.index]
    if (!element) {
      return
    }
    points.push({ line: element.line, column: element.column, module })
  }
  const definition = points.pop()
  return (
    definition && {
      ...definition,
      ...(points.length > 0 && { callSites: points.reverse() }),
    }
  )
}

function inspectionRole(target: InspectionTarget) {
  if (target.position.module !== undefined) {
    return "Shared component"
  }
  return target.usage ? "Page usage" : "Element definition"
}

function literalTextAt(
  source: string,
  point: SourceSpan
): JsxLiteral | undefined {
  const literals = jsxLiterals(source, tsx).filter(
    ({ kind, element }) =>
      kind === "child" &&
      element.line === point.line &&
      element.column === point.column
  )
  return literals.length === 1 && typeof literals[0].value === "string"
    ? literals[0]
    : undefined
}

export {
  entryName,
  inspectElement,
  inspectionRole,
  literalTextAt,
  rebaseInspection,
  sourceLines,
}
export type { InspectionTarget }
