import {
  jsxElements,
  removeElement,
  renameElement,
  replaceElement,
  replaceLiteral,
  setLiteralProp,
} from "@ts0/core/source"
import type { JsxEdit, JsxElement } from "@ts0/core/source"
import type { CallMetrics } from "@ts0/core"
import type { Catalog } from "@ts0/react"
import { admitRefusal, computeStyles } from "./view-refusal.js"
import type { ViewRefusal, ViewStyles } from "./view-refusal.js"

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

type ElementEdit = {
  line: number
  column?: number
  expected_tag: string
} & ElementAction

type ElementEditInput = {
  line: number
  column?: number
  expected_tag: string
  action: ElementAction["action"]
  prop?: string
  value?: string | number | boolean | null
  text?: string
  tag?: string
  jsx?: string
}

type ReadSliceInput = {
  full?: boolean
  module?: string
  offset?: number
  limit?: number
  declaration?: string
}

type SourceDiagnostic = { ok: false; code: string; message: string }

type ViewSnapshot = {
  readonly revision: string | number
  readonly source: string
  readonly modules?: Readonly<Record<string, string>>
}

/** `true` saved, `false` stale (re-read and retry), or why the host refused. */
type ViewCommitResult = boolean | ViewRefusal

type ViewDocument = {
  read(): ViewSnapshot | Promise<ViewSnapshot>
  /** Atomically commit if the revision still matches. Every change must advance it. */
  commit(
    expectedRevision: ViewSnapshot["revision"],
    next: Omit<ViewSnapshot, "revision">,
    options?: { readonly signal?: AbortSignal }
  ): ViewCommitResult | Promise<ViewCommitResult>
}

const topLevelDeclaration =
  /^(?:export\s+)?(?:(?:async\s+)?function(?:\s*\*\s*|\s+)|(?:const|let|var|type)\s+)([A-Za-z_$][\w$]*)/
const defaultSliceLimit = 120
const lineBreakGlobal = /\r\n|[\r\n\u2028\u2029]/g
const nonLfLineBreak = /\r|[\u2028\u2029]/
const lineNumberPrefix = /^\s*\d+\| /m
const maxExcerptChars = 2000
// Match the core compiler's default and hard source limits.
const defaultSourceLength = 65_536
const hardSourceLength = 262_144
const staleView: ViewRefusal = {
  code: "STALE_VIEW",
  message: "The view changed. Read the current source and retry.",
}
const commitRefused: ViewRefusal = {
  code: "COMMIT_REFUSED",
  message: "The host refused the change.",
}

function ownModule(
  modules: Readonly<Record<string, string>> | undefined,
  name: string
) {
  return modules && Object.hasOwn(modules, name) ? modules[name] : undefined
}

function sourceLines(source: string) {
  return source.split(/\r\n|[\r\n\u2028\u2029]/)
}

type FileEdit = {
  /** The edited module. Absent for the entry. */
  readonly module?: string | undefined
  readonly before: string
  readonly after: string
}

type EditError = {
  readonly code: string
  readonly message: string
  readonly line?: number | null | undefined
  readonly module?: string | undefined
}

/**
 * An edit's error message. An unknown name on a line the edit changed gets a
 * hint to declare it in the same call's edits.
 */
function editErrorMessage(
  { code, message, line, module }: EditError,
  { module: edited, before, after }: FileEdit
) {
  return code === "UNKNOWN_IDENTIFIER" &&
    typeof line === "number" &&
    module === edited &&
    editedLine(before, after, line)
    ? `${message} Declare it in the same call's edits as its first use, or declare it first.`
    : message
}

/** Whether a line of `after` is one the edit from `before` changed. */
function editedLine(before: string, after: string, line: number) {
  const old = sourceLines(before)
  const next = sourceLines(after)
  let head = 0
  while (head < old.length && old[head] === next[head]) {
    head++
  }
  let tail = 0
  while (
    tail < old.length - head &&
    tail < next.length - head &&
    old[old.length - 1 - tail] === next[next.length - 1 - tail]
  ) {
    tail++
  }
  return line > head && line <= next.length - tail
}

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

// A rejected write changes nothing, so the model must still make its change.
function rejectedWrite<T extends { ok: false }>(failure: T) {
  return {
    ...failure,
    retry: "Nothing was saved. Fix the error, then retry the intended change.",
  }
}

function diagnostic(code: string, message: string): SourceDiagnostic {
  return { ok: false, code, message }
}

function readSourceSlice(source: string, input: ReadSliceInput) {
  const lines = sourceLines(source)
  const totalLines = lines.length
  const ranges = declarationRanges(lines)
  const declarations = ranges.map(
    ({ name, startLine, endLine }) => `${name}:${startLine}-${endLine}`
  )
  const { offset, limit, declaration, full, module } = input
  const sliced =
    declaration !== undefined || offset !== undefined || limit !== undefined
  if (!sliced && full !== true && module === undefined) {
    return {
      ok: true as const,
      outline: true as const,
      totalLines,
      declarations,
    }
  }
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
  const endLine =
    range?.endLine ??
    (sliced
      ? Math.min(totalLines, startLine + (limit ?? defaultSliceLimit) - 1)
      : totalLines)
  return {
    ok: true as const,
    content: numberLines(lines.slice(startLine - 1, endLine), startLine),
    startLine,
    endLine,
    totalLines,
    declarations,
  }
}

function literalText(element?: JsxElement) {
  const children = element?.literalChildren
  return children?.length === 1 && typeof children[0].value === "string"
    ? children[0]
    : undefined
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
  const { line, column, expected_tag, action, ...fields } = input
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
  const at = { line, column, expected_tag }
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
  { line, column, expected_tag, ...action }: ElementEdit,
  elements = jsxElements(source, { jsx: true })
): { ok: true; edit: JsxEdit; updated?: JsxElement } | SourceDiagnostic {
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
    let enclosing: JsxElement | undefined
    for (let index = elements.length - 1; index >= 0; index--) {
      const candidate = elements[index]
      if (
        candidate.name === expected_tag &&
        candidate.line < line &&
        candidate.endLine >= line
      ) {
        enclosing = candidate
        break
      }
    }
    const hint = enclosing
      ? ` Enclosing <${enclosing.name}> starts at line ${enclosing.line}, column ${enclosing.column}.`
      : ""
    // The closest element start line at or before the line, and after it.
    const nearest: number[] = []
    for (const candidate of elements) {
      if (candidate.line > line) {
        nearest.push(candidate.line)
        break
      }
      nearest[0] = candidate.line
    }
    const near =
      nearest.length === 0
        ? ""
        : ` Elements start at line${nearest.length > 1 ? "s" : ""} ${nearest.join(" and ")}.`
    return diagnostic(
      "ELEMENT_NOT_FOUND",
      `No JSX element starts at ${point}.${near}${hint}`
    )
  }
  if (element.name !== expected_tag) {
    return diagnostic(
      "ELEMENT_MISMATCH",
      `Expected <${expected_tag}> at line ${element.line}, column ${element.column}, found <${element.name}>.`
    )
  }
  const applied = (edit: JsxEdit) => ({
    ok: true as const,
    edit,
    updated: edit.elementOf(element),
  })
  switch (action.action) {
    case "set_prop":
      return applied(setLiteralProp(element, action.prop, action.value))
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
      return applied(setLiteralProp(element, action.prop, undefined))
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
      return applied(replaceLiteral(literal, action.text))
    }
    case "rename":
      return applied(renameElement(element, action.tag))
    case "replace":
      return applied(replaceElement(element, action.jsx))
    case "remove":
      return applied(removeElement(element))
  }
}

type SpanReplacement = { ok: true; source: string } | SourceDiagnostic

function sourceLimit(length: number, maxSourceLength: number) {
  return diagnostic(
    "SOURCE_LIMIT",
    `Source length ${length} exceeds limit of ${maxSourceLength}.`
  )
}

function replaceNormalizedLineBreaks(
  source: string,
  oldString: string,
  newString: string,
  replaceAll: boolean,
  maxSourceLength: number
): SpanReplacement {
  const map: number[] = []
  const chunks: string[] = []
  let last = 0
  let fallbackEol = "\n"
  for (const match of source.matchAll(lineBreakGlobal)) {
    const at = match.index
    if (fallbackEol === "\n" && match[0] !== "\n") {
      fallbackEol = match[0]
    }
    if (at > last) {
      chunks.push(source.slice(last, at))
      for (let index = last; index < at; index++) {
        map.push(index)
      }
    }
    chunks.push("\n")
    map.push(at)
    last = at + match[0].length
  }
  if (last < source.length) {
    chunks.push(source.slice(last))
    for (let index = last; index < source.length; index++) {
      map.push(index)
    }
  }
  map.push(source.length)
  const normalized = chunks.join("")
  const target = oldString.replace(lineBreakGlobal, "\n")
  const first = normalized.indexOf(target)
  if (first < 0) {
    return noSpanMatch(source, oldString)
  }
  if (!replaceAll && normalized.indexOf(target, first + 1) >= 0) {
    return multipleSpanMatches()
  }

  let textLength = newString.length
  let lineBreaks = 0
  for (const [eol] of newString.matchAll(lineBreakGlobal)) {
    textLength -= eol.length
    lineBreaks++
  }
  const firstBreak = target.indexOf("\n")
  const spans: { start: number; end: number; eol: string }[] = []
  let length = source.length
  let hit = first
  while (hit >= 0) {
    const start = map[hit]
    const end = map[hit + target.length]
    const at = hit + firstBreak
    const eol =
      firstBreak < 0 ? fallbackEol : source.slice(map[at], map[at + 1])
    length += textLength + lineBreaks * eol.length - (end - start)
    spans.push({ start, end, eol })
    hit = replaceAll ? normalized.indexOf(target, hit + target.length) : -1
  }
  if (length > maxSourceLength) {
    return sourceLimit(length, maxSourceLength)
  }

  const output: string[] = []
  let cursor = 0
  for (const { start, end, eol } of spans) {
    output.push(
      source.slice(cursor, start),
      newString.replace(lineBreakGlobal, eol)
    )
    cursor = end
  }
  output.push(source.slice(cursor))
  const next = output.join("")
  return next === source
    ? diagnostic(
        "EDIT_MATCH",
        "The replacement leaves the source unchanged after preserving its line endings."
      )
    : { ok: true, source: next }
}

// The saved lines that old_string's unique lines all place at one offset.
function nearestSpan(lines: readonly string[], wanted: readonly string[]) {
  // Each trimmed source line maps to its index, or -1 when it repeats.
  const once = new Map<string, number>()
  for (const [index, line] of lines.entries()) {
    const text = line.trim()
    once.set(text, once.has(text) ? -1 : index)
  }
  const offsets = new Set<number>()
  for (const [index, line] of wanted.entries()) {
    const at = once.get(line.trim()) ?? -1
    if (line.trim() !== "" && at >= 0) {
      offsets.add(at - index)
    }
  }
  if (offsets.size !== 1) {
    return undefined
  }
  const [offset] = offsets
  const start = Math.max(0, offset)
  const end = Math.min(lines.length, offset + wanted.length)
  const text = lines.slice(start, end).join("\n")
  return text.length > maxExcerptChars
    ? undefined
    : `lines ${start + 1}-${end}:\n${text}`
}

function noSpanMatch(source: string, oldString: string) {
  const wanted = sourceLines(
    oldString.replace(/(?:\r\n|[\r\n\u2028\u2029])$/, "")
  )
  const span = nearestSpan(sourceLines(source), wanted)
  return diagnostic(
    "EDIT_MATCH",
    `old_string was not found. ${
      lineNumberPrefix.test(oldString)
        ? 'Remove line-number prefixes such as "12| ".'
        : span
          ? `Copy it exactly from the closest saved text, ${span}`
          : "Reread the code you are editing and copy old_string exactly."
    }`
  )
}

function multipleSpanMatches() {
  return diagnostic(
    "EDIT_MATCH",
    "old_string matched multiple times. Add surrounding context or set replace_all: true."
  )
}

function replaceSourceSpan(
  source: string,
  oldString: string,
  newString: string,
  replaceAll = false,
  maxSourceLength = defaultSourceLength
): SpanReplacement {
  if (!oldString) {
    return diagnostic("EDIT_MATCH", "old_string must be nonempty.")
  }
  if (
    !Number.isSafeInteger(maxSourceLength) ||
    maxSourceLength < 1 ||
    maxSourceLength > hardSourceLength
  ) {
    return diagnostic(
      "INVALID_LIMIT",
      `Limit "maxSourceLength" must be an integer between 1 and ${hardSourceLength}.`
    )
  }
  if (
    nonLfLineBreak.test(source) ||
    nonLfLineBreak.test(oldString) ||
    nonLfLineBreak.test(newString)
  ) {
    return replaceNormalizedLineBreaks(
      source,
      oldString,
      newString,
      replaceAll,
      maxSourceLength
    )
  }
  const index = source.indexOf(oldString)
  if (index < 0) {
    return noSpanMatch(source, oldString)
  }
  if (!replaceAll && source.indexOf(oldString, index + 1) >= 0) {
    return multipleSpanMatches()
  }
  let matches = 1
  if (replaceAll) {
    let hit = index
    while ((hit = source.indexOf(oldString, hit + oldString.length)) >= 0) {
      matches++
    }
  }
  const length = source.length + matches * (newString.length - oldString.length)
  if (length > maxSourceLength) {
    return sourceLimit(length, maxSourceLength)
  }
  return {
    ok: true,
    source: replaceAll
      ? source.split(oldString).join(newString)
      : source.slice(0, index) +
        newString +
        source.slice(index + oldString.length),
  }
}

type SourceEdit = {
  readonly old_string: string
  readonly new_string: string
  readonly replace_all?: boolean | undefined
}

function unchangedSpan({ old_string, new_string }: SourceEdit) {
  return old_string !== "" && old_string === new_string
}

/**
 * Applies `edits` in order, each to the text the earlier ones left. Fails at
 * the first edit that does not apply. If it replaces a span with itself,
 * identify every such edit so the caller can remove them in one retry.
 */
function applySourceEdits(
  source: string,
  edits: readonly SourceEdit[],
  maxSourceLength?: number
): SpanReplacement {
  let next = source
  for (const [index, edit] of edits.entries()) {
    if (unchangedSpan(edit)) {
      const unchanged = edits.flatMap((item, i) =>
        unchangedSpan(item) ? [`edits[${i}]`] : []
      )
      return diagnostic(
        "EDIT_MATCH",
        `${unchanged.join(", ")}: old_string is identical to new_string. Remove the unchanged edits and resend the intended changes.`
      )
    }
    const applied = replaceSourceSpan(
      next,
      edit.old_string,
      edit.new_string,
      edit.replace_all,
      maxSourceLength
    )
    if (!applied.ok) {
      return diagnostic(applied.code, `edits[${index}]: ${applied.message}`)
    }
    next = applied.source
  }
  return next === source
    ? diagnostic("EDIT_NOOP", "The edits leave the source unchanged.")
    : { ok: true, source: next }
}

/** Why a commit did not save, or undefined once it saved. */
function commitFailure(result: unknown): ViewRefusal | undefined {
  if (result === true) {
    return undefined
  }
  return result === false ? staleView : admitRefusal(result, commitRefused)
}

function toolFailure(code: string, message: string) {
  return { ok: false as const, error: { code, message } }
}

// Every catalog component, or those whose names start with `prefix`.
function componentList(
  catalog: Catalog,
  notes: readonly string[],
  prefix = ""
) {
  return {
    ok: true as const,
    module: catalog.module,
    components: Object.fromEntries(
      Object.keys(catalog.imports)
        .filter((name) => name.startsWith(prefix))
        .map((name) => [name, catalog.componentOf(name)])
    ),
    notes,
  }
}

/**
 * Settles as `work()` does, or rejects with the signal's reason once it
 * aborts. The listener is in place before `work()` starts, so a synchronous
 * abort inside it is seen.
 */
async function untilAborted<T>(
  work: () => T | PromiseLike<T>,
  signal: AbortSignal | undefined
): Promise<T> {
  if (!signal) {
    return work()
  }
  signal.throwIfAborted()
  let onAbort = () => {}
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(signal.reason)
    signal.addEventListener("abort", onAbort, { once: true })
  })
  aborted.catch(() => {})
  try {
    const value = await Promise.race([work(), aborted])
    signal.throwIfAborted()
    return value
  } finally {
    signal.removeEventListener("abort", onAbort)
  }
}

// Reads a slice of the entry or a module, with the render budget when it compiles.
function readFiles(
  { source, modules }: Omit<ViewSnapshot, "revision">,
  input: ReadSliceInput,
  budgetOf: () => CallMetrics
) {
  const { module, full } = input
  const text = module === undefined ? source : ownModule(modules, module)
  if (text === undefined) {
    return toolFailure(
      "UNKNOWN_MODULE",
      "Read the entry outline for available modules."
    )
  }
  const slice = readSourceSlice(text, input)
  if (!slice.ok) {
    return toolFailure(slice.code, slice.message)
  }
  const availableModules = Object.keys(modules ?? {})
  // Invalid drafts can still be read and repaired.
  let budget: CallMetrics | undefined
  try {
    budget = budgetOf()
  } catch {
    // The read itself requires only source.
  }
  const fullRead = full === true && module === undefined
  return {
    ...slice,
    ...(budget && { budget }),
    ...(availableModules.length > 0 && { availableModules }),
    ...(fullRead &&
      availableModules.length > 0 && {
        modules: Object.fromEntries(
          availableModules.map((name) => [
            name,
            numberLines(sourceLines(modules![name]!)),
          ])
        ),
      }),
  }
}

export {
  applyElementEdit,
  applySourceEdits,
  canSetElementText,
  commitFailure,
  componentList,
  computeStyles,
  declarationAtLine,
  editErrorMessage,
  listDeclarations,
  literalText,
  numberLines,
  ownModule,
  parseElementEdit,
  readFiles,
  readSourceSlice,
  rejectedWrite,
  sourceLines,
  toolFailure,
  untilAborted,
}
export type {
  EditError,
  ElementEdit,
  FileEdit,
  SourceDiagnostic,
  SourceEdit,
  ViewCommitResult,
  ViewDocument,
  ViewRefusal,
  ViewSnapshot,
  ViewStyles,
}
