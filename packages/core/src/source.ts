import { link } from "./link.js"
import {
  assertNotActiveGuest,
  assertString,
  createProgram,
  readCompileInputs,
  readLiteralValue,
  readPreviewInputs,
} from "./boundary.js"
import { computeSpan, isTrojanSource, makeError, Ts0Error } from "./errors.js"
import type {
  CompileOptions,
  PreviewOptions,
  Program,
  ResolvedLimits,
  SourceSpan,
} from "./errors.js"
import { parse, parsePrefix } from "./parse.js"
import { isJsxName, scan, scanPrefix } from "./scan.js"

/**
 * Measures the syntax of a source that is still being written, such as a
 * program a model is streaming.
 *
 * Returns a UTF-16 offset at the end of a top-level declaration, or 0. A
 * declaration counts only when every token the scanner and parser read to
 * decide it was scanned without reading past the end of `source`, and no
 * earlier `<` still waits for its lookahead.
 *
 * The offset is stable under append: for any text `t`, the result for
 * `source + t` is at least the result for `source`, and the declarations in
 * `source.slice(0, result)` parse to the same declarations at the start of
 * `source + t`.
 *
 * An error that more text could still change is deferred. An error raised
 * from settled tokens alone, and every input, limit and `TROJAN_SOURCE` error,
 * throws as `compile` reports it. Only scanning and parsing run: binding and
 * runtime errors, such as `DUPLICATE_BINDING` or `MEMORY_LIMIT`, are found by
 * compiling the slice.
 * @experimental
 */
function declarationPrefixLength(
  source: string,
  options?: Pick<CompileOptions, "jsx" | "limits">
): number {
  const { limits, jsx } = readCompileInputs(source, options)
  const { scanned, firm } = scanPrefix(source, limits, jsx)
  return parsePrefix(source, scanned, limits, jsx, firm)
}

/**
 * Compiles a preview of a source that is still being written. It is `compile`
 * plus `jsxFallback`: a capitalized JSX tag whose name, or member root,
 * resolves to nothing becomes `{ type: jsxFallback, props: {}, children: [] }`
 * without evaluating its attributes or children. Any other reference to an
 * unknown name still raises `UNKNOWN_IDENTIFIER`. Grant a preview only inert
 * element types, so it never calls the host.
 * @experimental
 */
function compilePreview(source: string, options?: PreviewOptions): Program {
  assertNotActiveGuest()
  const inputs = readPreviewInputs(source, options)
  const { bound, modules } = link(inputs)
  return createProgram(source, bound, inputs.limits, inputs.imports, modules)
}

type LiteralValue = string | number | boolean | null
type JsxElement = SourceSpan & {
  readonly name: string
  readonly start: number
  readonly end: number
  readonly endLine: number
  readonly endColumn: number
}
type PropKind = "literal" | "dynamic" | "reserved"
type JsxElementCapabilities = {
  /** Written attributes by key, or null when a spread or duplicate blocks all prop edits. */
  readonly props: Readonly<Record<string, PropKind | undefined>> | null
  readonly canRemove: boolean
  canSetLiteralProp(key: string, value: LiteralValue | undefined): boolean
  canRenameElement(name: string): boolean
  canReplaceElement(jsx: string): boolean
}
type JsxLiteral = {
  readonly element: JsxElement
  readonly value: LiteralValue
  readonly start: number
  readonly end: number
} & (
  | { readonly kind: "prop"; readonly key: string }
  | { readonly kind: "child"; readonly key?: never }
)

// Only frozen handles issued by the parser authorize edits to their snapshot.
const knownLiterals = new WeakSet<JsxLiteral>()

type Attribute = {
  start: number
  end: number
  literal?: { start: number; value: LiteralValue }
}
type ElementSource = {
  snapshot: { source: string; limits: ResolvedLimits; count: number }
  index: number
  after: number
  directChild: boolean
  nameStart: number
  nameEnd: number
  closing?: { start: number; end: number }
  textBefore?: string
  textAfter?: string
  attributes: Map<string, Attribute>
  ambiguous: boolean
  insert: number
}
const elementSources = new WeakMap<JsxElement, ElementSource>()
type SourceOptions = Pick<CompileOptions, "jsx" | "limits">

function inspectJsx(
  source: string,
  { limits, jsx }: { limits: ResolvedLimits; jsx: boolean },
  literals?: JsxLiteral[]
) {
  const scanned = scan(source, limits, jsx)
  const snapshot = { source, limits, count: 0 }
  const { tokens } = scanned
  const elements: JsxElement[] = []
  let previous = 0
  let line = 1
  let column = 1
  // Opening and exclusive end offsets arrive in order, even for nested tags.
  function advance(offset: number) {
    const delta = computeSpan(source.slice(previous, offset), offset - previous)
    line += delta.line - 1
    column = delta.column + (delta.line === 1 ? column - 1 : 0)
    previous = offset
  }
  parse(source, scanned, limits, jsx, (name, open, lastName, directChild) => {
    const start = tokens[open]!.start
    const nameEnd = tokens[lastName]!.end
    advance(start)
    const element = {
      name,
      line,
      column,
      start,
      end: 0,
      endLine: 0,
      endColumn: 0,
    }
    const info: ElementSource = {
      snapshot,
      index: elements.length,
      after: 0,
      directChild,
      nameStart: tokens[open + 1]!.start,
      nameEnd,
      attributes: new Map(),
      insert: nameEnd,
      ambiguous: false,
    }
    elements.push(element)
    elementSources.set(element, info)
    let pending: Attribute["literal"]
    return {
      literal(value, start, end, key) {
        if (key !== undefined) {
          pending = { value, start }
        }
        if (literals !== undefined) {
          const position =
            key === undefined
              ? { kind: "child" as const }
              : { kind: "prop" as const, key }
          const literal = Object.freeze({
            element,
            ...position,
            value,
            start,
            end,
          })
          knownLiterals.add(literal)
          literals.push(literal)
        }
      },
      attribute(key, start, end) {
        info.insert = end
        if (key === undefined || info.attributes.has(key)) {
          info.ambiguous = true
        } else {
          // A bare attribute has an implicit true value and no value token.
          const literal =
            start + key.length === end ? { start: end, value: true } : pending
          info.attributes.set(key, { start, end, literal })
        }
        pending = undefined
      },
      close(last) {
        const { start: endStart, end } = tokens[last]!
        if (end - endStart === 1) {
          // Paired names have identical token counts, even with different spacing.
          info.closing = {
            start: tokens[last - (lastName - open)]!.start,
            end: tokens[last - 1]!.end,
          }
        }
        const before = tokens[open - 1]
        const after = tokens[last + 1]
        if (before?.kind === "jsxText") {
          info.textBefore = before.value as string
        }
        if (after?.kind === "jsxText") {
          info.textAfter = after.value as string
        }
        info.after = elements.length
        advance(end)
        Object.assign(element, { end, endLine: line, endColumn: column })
        Object.freeze(element)
      },
    }
  })
  snapshot.count = elements.length
  return Object.freeze(elements)
}

/** Named JSX elements in opening-tag order. End offsets and coordinates are exclusive. */
function jsxElements(
  source: string,
  options?: SourceOptions
): readonly JsxElement[] {
  return inspectJsx(source, readCompileInputs(source, options))
}

/** Collects literal JSX positions from a complete source, without binding it. Pass `{ jsx: true }` for TSX. */
function jsxLiterals(
  source: string,
  options?: SourceOptions
): readonly JsxLiteral[] {
  const literals: JsxLiteral[] = []
  inspectJsx(source, readCompileInputs(source, options), literals)
  return Object.freeze(literals)
}

function writeLiteral(
  raw: string,
  kind: JsxLiteral["kind"],
  value: LiteralValue
): string {
  const json = Object.is(value, -0) ? "-0" : JSON.stringify(value)
  const escaped = json.replace(/[\u061c\u200e-\u2069]/g, (ch) =>
    isTrojanSource(ch.charCodeAt(0)) || ch === "\u2028" || ch === "\u2029"
      ? "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0")
      : ch
  )
  const container = "{" + escaped + "}"
  if (raw.startsWith("{")) {
    return container
  }
  const plain =
    typeof value === "string" && json === escaped && !/[&\r\n]/.test(value)
  if (kind === "prop") {
    return plain && !value.includes('"') ? '"' + value + '"' : container
  }
  const text =
    plain && value !== "" && value.trim() === value && !/[{}<>\t]/.test(value)
      ? value
      : container
  // Only horizontal whitespace adjoining a line break cooks away at the edges.
  const before = raw.match(/^[ \t\r\n]*/u)![0]
  const after = raw.match(/(?<![ \t\r\n])[ \t\r\n]*$/u)?.[0] ?? ""
  return (
    (/[\r\n]/.test(before) ? before : "") +
    text +
    (/[\r\n]/.test(after) ? after : "")
  )
}

/** Returns the source of a `jsxLiterals` literal with that literal replaced by a primitive that reads back unchanged. */
function replaceLiteral(literal: JsxLiteral, value: LiteralValue): string {
  if (!knownLiterals.has(literal)) {
    throw makeError(
      "INVALID_INPUT",
      "Pass a literal that jsxLiterals returned."
    )
  }
  const { source, limits } = elementSources.get(literal.element)!.snapshot
  const written = readLiteralValue(value)
  if (typeof written === "string") {
    checkLength(written.length, limits)
  }
  const { start, end, kind } = literal
  const replacement = writeLiteral(source.slice(start, end), kind, written)
  const result = source.slice(0, start) + replacement + source.slice(end)
  checkLength(result.length, limits)
  parse(result, scan(result, limits, true), limits, true)
  return result
}

function requireElement(element: JsxElement): ElementSource {
  const info = elementSources.get(element)
  if (info === undefined) {
    throw makeError(
      "INVALID_INPUT",
      "Pass an element returned by JSX source inspection."
    )
  }
  return info
}

function checkLength(length: number, limits: ResolvedLimits): void {
  if (length > limits.maxSourceLength) {
    throw makeError("SOURCE_LIMIT", "The edit exceeds the source length limit.")
  }
}

function isReservedProp(key: string): boolean {
  return key === "__proto__" || key === "children"
}

/** Set a literal attribute on its original source snapshot. Pass undefined to remove it. */
function setLiteralProp(
  element: JsxElement,
  key: string,
  value: LiteralValue | undefined
): string {
  const info = requireElement(element)
  const { source, limits, count } = info.snapshot
  assertString(key, "key")
  if (
    key.length > limits.maxSourceLength ||
    !isJsxName(key) ||
    isReservedProp(key)
  ) {
    throw makeError("INVALID_INPUT", "Expected an editable JSX attribute name.")
  }
  const attr = info.attributes.get(key)
  if (info.ambiguous || (attr !== undefined && attr.literal === undefined)) {
    throw makeError(
      "INVALID_INPUT",
      "A literal prop edit requires an unambiguous literal or absent attribute."
    )
  }
  if (arguments.length < 3) {
    throw makeError(
      "INVALID_INPUT",
      "Pass a primitive value or undefined to remove the prop."
    )
  }
  let start = attr?.start ?? info.insert
  const end = attr?.end ?? info.insert
  let replacement = ""
  if (value === undefined) {
    if (attr === undefined) {
      return source
    }
    // Keep a separator when the following attribute abuts this one.
    if (!isJsxName(source.charAt(end))) {
      while (start > 0 && /\s/.test(source[start - 1]!)) {
        start--
      }
    }
  } else {
    const written = readLiteralValue(value)
    if (typeof written === "string") {
      checkLength(written.length, limits)
    }
    start = attr?.literal?.start ?? info.insert
    replacement = writeLiteral(source.slice(start, end), "prop", written)
    if (attr === undefined) {
      replacement = " " + key + "=" + replacement
    } else if (start === end) {
      replacement = "=" + replacement
    }
  }
  const result = source.slice(0, start) + replacement + source.slice(end)
  checkLength(result.length, limits)
  const elements = inspectJsx(result, { jsx: true, limits })
  const target = elements.find((candidate) => candidate.start === element.start)
  const updated = target && elementSources.get(target)!.attributes.get(key)
  if (
    elements.length !== count ||
    target?.name !== element.name ||
    (value === undefined
      ? updated !== undefined
      : !Object.is(updated?.literal?.value, value))
  ) {
    throw makeError(
      "INVALID_INPUT",
      "The JSX attribute edit did not round-trip."
    )
  }
  return result
}

/** Rename the opening and closing tags of a named element in its source snapshot. */
function renameElement(element: JsxElement, name: string): string {
  const { snapshot, index, nameStart, nameEnd, closing } =
    requireElement(element)
  const { source, limits } = snapshot
  assertString(name, "name")
  checkLength(name.length, limits)
  if (!name.split(".").every(isJsxName)) {
    throw makeError("INVALID_INPUT", "Expected a JSX tag name.")
  }
  let suffix = source.slice(nameEnd)
  if (closing !== undefined) {
    suffix =
      source.slice(nameEnd, closing.start) + name + source.slice(closing.end)
  }
  const result = source.slice(0, nameStart) + name + suffix
  checkLength(result.length, limits)
  const updated = inspectJsx(result, { jsx: true, limits })
  if (
    updated.length !== snapshot.count ||
    updated[index]?.name !== name ||
    updated[index]?.start !== element.start
  ) {
    throw makeError("INVALID_INPUT", "The JSX tag rename did not round-trip.")
  }
  return result
}

/** Replace an element in its source snapshot with exactly one complete named JSX element. */
function replaceElement(element: JsxElement, jsx: string): string {
  const info = requireElement(element)
  const { source, limits, count } = info.snapshot
  assertString(jsx, "jsx")
  checkLength(
    source.length - (element.end - element.start) + jsx.length,
    limits
  )
  const result =
    source.slice(0, element.start) + jsx + source.slice(element.end)
  const elements = inspectJsx(result, { jsx: true, limits })
  const target = elements[info.index]
  if (
    target?.start !== element.start ||
    target.end !== element.start + jsx.length ||
    elements.length - elementSources.get(target)!.after !== count - info.after
  ) {
    throw makeError("INVALID_INPUT", "Expected exactly one named JSX element.")
  }
  return result
}

/** Remove a direct JSX child in its source snapshot, preserving all neighboring text children. */
function removeElement(element: JsxElement): string {
  const { snapshot, directChild, textBefore, textAfter } =
    requireElement(element)
  if (!directChild) {
    throw makeError("INVALID_INPUT", "Only direct JSX children can be removed.")
  }
  const { source, limits } = snapshot
  const result = source.slice(0, element.start) + source.slice(element.end)
  const scanned = scan(result, limits, true)
  parse(result, scanned, limits, true)
  // After deletion the scanner can cook the two sides as one JSX text run.
  const neighbor = scanned.tokens.find(
    (t) =>
      t.kind === "jsxText" && t.start <= element.start && t.end >= element.start
  )
  if (
    (textBefore !== undefined && textAfter !== undefined) ||
    neighbor?.value !== (textBefore ?? textAfter)
  ) {
    throw makeError(
      "INVALID_INPUT",
      "Removing this child would change adjacent JSX text."
    )
  }
  return result
}

// Edits are pure. Checking the actual edit includes contextual parsing and the
// snapshot's limits without maintaining a second set of acceptance rules.
function acceptsEdit(edit: () => string): boolean {
  try {
    edit()
    return true
  } catch (error) {
    if (error instanceof Ts0Error) {
      return false
    }
    throw error
  }
}

/** Inspect one original handle and preflight edits against its complete snapshot. */
function jsxElementCapabilities(element: JsxElement): JsxElementCapabilities {
  const info = requireElement(element)
  let props: Record<string, PropKind | undefined> | null = null
  if (!info.ambiguous) {
    props = Object.create(null) as Record<string, PropKind | undefined>
    for (const [key, attr] of info.attributes) {
      props[key] = isReservedProp(key)
        ? "reserved"
        : attr.literal === undefined
          ? "dynamic"
          : "literal"
    }
    Object.freeze(props)
  }
  let removable: boolean | undefined
  return Object.freeze({
    props,
    get canRemove() {
      return (removable ??=
        info.directChild && acceptsEdit(() => removeElement(element)))
    },
    canSetLiteralProp(...args: [key: string, value: LiteralValue | undefined]) {
      return acceptsEdit(() => setLiteralProp(element, ...args))
    },
    canRenameElement(name: string) {
      return acceptsEdit(() => renameElement(element, name))
    },
    canReplaceElement(jsx: string) {
      return acceptsEdit(() => replaceElement(element, jsx))
    },
  })
}

export {
  compilePreview,
  declarationPrefixLength,
  jsxElementCapabilities,
  jsxElements,
  jsxLiterals,
  removeElement,
  renameElement,
  replaceElement,
  replaceLiteral,
  setLiteralProp,
}
export type { JsxElement, JsxElementCapabilities, JsxLiteral, PreviewOptions }
