import { jsxElements } from "@ts0/core/source"
import type { JsxEdit, JsxElement } from "@ts0/core/source"
import type { SourceSpan } from "@ts0/core"
import type { JsxElementSpan } from "@ts0/react"
import { sourceAt } from "./story"
import type { StoryFiles } from "./story"

const entryName = "View.ts0.tsx"
const inspections = new WeakMap<
  StoryFiles,
  Map<string | undefined, readonly JsxElement[]>
>()

// Match the line breaks counted by ts0's diagnostics and JSX positions.
function sourceLines(source: string) {
  return source.split(/\r\n|[\r\n\u2028\u2029]/)
}

function fileElements(snapshot: StoryFiles, module?: string) {
  const files =
    inspections.get(snapshot) ??
    new Map<string | undefined, readonly JsxElement[]>()
  let elements = files.get(module)
  if (!elements) {
    const source = sourceAt(snapshot, module)
    if (source === undefined) {
      return
    }
    elements = jsxElements(source, { jsx: true })
    files.set(module, elements)
    inspections.set(snapshot, files)
  }
  return elements
}

function elementAt(snapshot: StoryFiles, point: SourceSpan) {
  return fileElements(snapshot, point.module)?.find(
    ({ line, column }) => line === point.line && column === point.column
  )
}

function carryInspections(
  before: StoryFiles,
  after: StoryFiles,
  change?: { module?: string; edit: JsxEdit }
) {
  const files = inspections.get(before)
  if (change) {
    inspections.set(
      after,
      new Map(files).set(change.module, change.edit.elements)
    )
  } else if (files) {
    inspections.set(after, files)
  }
}

function literalText(element?: JsxElement) {
  const children = element?.literalChildren
  return children?.length === 1 && typeof children[0].value === "string"
    ? children[0]
    : undefined
}

function inspectElement(snapshot: StoryFiles, origin: JsxElementSpan) {
  const callers = origin.callSites ?? []
  const targets = []
  for (const position of [...callers].reverse().concat(origin)) {
    const element = elementAt(snapshot, position)
    if (!element) {
      return
    }
    targets.push({
      element,
      position,
      usage: targets.length < callers.length,
      text: literalText(element),
      literalProps: element.attributes.filter(
        (attr) => attr.kind === "literal"
      ),
    })
  }
  const definition = targets[callers.length]!
  const nearest = targets.at(-2)
  const active =
    !definition.text &&
    nearest &&
    !nearest.element.propEditsBlocked &&
    nearest.literalProps.some(({ value }) => value !== null)
      ? nearest
      : definition
  return { targets, active: targets.indexOf(active) }
}

type InspectionTarget = NonNullable<
  ReturnType<typeof inspectElement>
>["targets"][number]

function rebaseInspection(
  targets: readonly InspectionTarget[],
  module: string | undefined,
  edit: JsxEdit
): JsxElementSpan | undefined {
  const points: SourceSpan[] = []
  for (const { element, position } of targets) {
    const point =
      position.module === module ? edit.elementOf(element) : position
    if (!point) {
      return
    }
    points.push({
      line: point.line,
      column: point.column,
      module: position.module,
    })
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

export {
  elementAt,
  entryName,
  fileElements,
  inspectElement,
  inspectionRole,
  literalText,
  rebaseInspection,
  carryInspections,
  sourceLines,
}
export type { InspectionTarget }
