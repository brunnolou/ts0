import { link } from "./link.js"
import {
  assertNotActiveGuest,
  assertString,
  createProgram,
  readCompileInputs,
  readLiteralValue,
  readPreviewInputs,
} from "./boundary.js"
import { computeSpan, isTrojanSource, makeError } from "./errors.js"
import type {
  CompileOptions,
  PreviewOptions,
  Program,
  ResolvedLimits,
  SourceSpan,
} from "./errors.js"
import { parse, parsePrefix } from "./parse.js"
import { cookJsxText, isJsxName, scan, scanPrefix } from "./scan.js"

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
type JsxAttribute =
  | {
      readonly key: string
      readonly kind: "literal"
      readonly value: LiteralValue
    }
  | { readonly key: string; readonly kind: "dynamic" | "reserved" }

type JsxLiteral = {
  readonly value: LiteralValue
  readonly start: number
  readonly end: number
}

type JsxElement = SourceSpan & {
  readonly name: string
  readonly start: number
  readonly end: number
  readonly endLine: number
  readonly endColumn: number
  /** Named attributes in written order, including duplicates. */
  readonly attributes: readonly JsxAttribute[]
  readonly literalChildren: readonly JsxLiteral[]
  /** First spread or duplicate that blocks literal prop edits. */
  readonly propEditsBlocked?: "spread" | "duplicate"
  /** Structural eligibility. A submitted edit still checks the full syntax and limits. */
  readonly removeBlocked?: "not-direct-child" | "adjacent-text"
}

type JsxEdit = {
  readonly source: string
  /** Named elements in the validated result, in opening-tag order. */
  readonly elements: readonly JsxElement[]
  /** Updated handle for an original handle from this inspection. Removed elements and replaced descendants return undefined. */
  elementOf(original: JsxElement): JsxElement | undefined
}

const literalOwners = new WeakMap<JsxLiteral, JsxElement>()

type Attribute = {
  start: number
  end: number
  literal?: { start: number; value: LiteralValue }
}
type ElementSource = {
  snapshot: {
    source: string
    limits: ResolvedLimits
    elements: readonly JsxElement[]
  }
  index: number
  after: number
  nameStart: number
  nameEnd: number
  closing?: { start: number; end: number }
  attributes: Map<string, Attribute>
  insert: number
}
const elementSources = new WeakMap<JsxElement, ElementSource>()
type SourceOptions = Pick<CompileOptions, "jsx" | "limits">

function inspectJsx(
  source: string,
  { limits, jsx }: { limits: ResolvedLimits; jsx: boolean }
) {
  const scanned = scan(source, limits, jsx)
  const { tokens } = scanned
  const elements: JsxElement[] = []
  const snapshot = { source, limits, elements }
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
    const attributes: JsxAttribute[] = []
    const literalChildren: JsxLiteral[] = []
    const element = {
      attributes,
      literalChildren,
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
      nameStart: tokens[open + 1]!.start,
      nameEnd,
      attributes: new Map(),
      insert: nameEnd,
    }
    elements.push(element)
    elementSources.set(element, info)
    let propEditsBlocked: JsxElement["propEditsBlocked"]
    let pending: Attribute["literal"]
    return {
      literal(value, start, end, key) {
        if (key !== undefined) {
          pending = { value, start }
        } else {
          const literal = Object.freeze({ value, start, end })
          literalOwners.set(literal, element)
          literalChildren.push(literal)
        }
      },
      attribute(key, start, end) {
        info.insert = end
        if (key === undefined) {
          propEditsBlocked ??= "spread"
        } else {
          if (info.attributes.has(key)) {
            propEditsBlocked ??= "duplicate"
          }
          const literal =
            start + key.length === end ? { start: end, value: true } : pending
          info.attributes.set(key, { start, end, literal })
          const attr: JsxAttribute = isReservedProp(key)
            ? { key, kind: "reserved" }
            : literal
              ? { key, kind: "literal", value: literal.value }
              : { key, kind: "dynamic" }
          attributes.push(Object.freeze(attr))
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
        let removeBlocked: JsxElement["removeBlocked"]
        if (!directChild) {
          removeBlocked = "not-direct-child"
        } else {
          const before = tokens[open - 1]!
          const after = tokens[last + 1]!
          const left = before.kind === "jsxText"
          const right = after.kind === "jsxText"
          // The scanner omits whitespace-only runs that cook to the empty string.
          const from = left ? before.start : before.end
          const to = right ? after.end : after.start
          if (
            (left && right) ||
            (from < start &&
              end < to &&
              cookJsxText(source.slice(from, start) + source.slice(end, to)) !==
                (left ? before.value : right ? after.value : ""))
          ) {
            removeBlocked = "adjacent-text"
          }
        }
        info.after = elements.length
        advance(end)
        Object.assign(element, {
          end,
          endLine: line,
          endColumn: column,
          propEditsBlocked,
          removeBlocked,
        })
        Object.freeze(attributes)
        Object.freeze(literalChildren)
        Object.freeze(element)
      },
    }
  })
  return Object.freeze(elements)
}

/** Named JSX elements in opening-tag order. End offsets and coordinates are exclusive. */
function jsxElements(
  source: string,
  options?: SourceOptions
): readonly JsxElement[] {
  return inspectJsx(source, readCompileInputs(source, options))
}

function writeLiteral(
  raw: string,
  kind: "prop" | "child",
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

/** Replace one literal child of a named JSX element in its source snapshot. */
function replaceLiteral(literal: JsxLiteral, value: LiteralValue): JsxEdit {
  const owner = literalOwners.get(literal)
  if (owner === undefined) {
    throw makeError(
      "INVALID_INPUT",
      "Pass a literal from an element's literalChildren."
    )
  }
  const info = requireElement(owner)
  const { source, limits } = info.snapshot
  const written = readLiteralValue(value)
  if (typeof written === "string") {
    checkLength(written.length, limits)
  }
  const { start, end } = literal
  const replacement = writeLiteral(source.slice(start, end), "child", written)
  const result = source.slice(0, start) + replacement + source.slice(end)
  checkLength(result.length, limits)
  const elements = inspectJsx(result, { jsx: true, limits })
  if (elements.length !== info.snapshot.elements.length) {
    throw makeError("INVALID_INPUT", "The JSX child edit did not round-trip.")
  }
  return editResult(result, elements, info)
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

function editResult(
  source: string,
  elements: readonly JsxElement[],
  target: ElementSource,
  subtree?: "removed" | "replaced"
): JsxEdit {
  return Object.freeze({
    source,
    elements,
    elementOf(original: JsxElement) {
      const { snapshot, index } = requireElement(original)
      if (snapshot !== target.snapshot) {
        throw makeError(
          "INVALID_INPUT",
          "Pass an element from the edited inspection."
        )
      }
      if (subtree && index >= target.index) {
        if (index >= target.after) {
          return elements[index + elements.length - snapshot.elements.length]
        }
        if (subtree === "removed" || index !== target.index) {
          return undefined
        }
      }
      return elements[index]
    },
  })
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
): JsxEdit {
  const info = requireElement(element)
  const { source, limits, elements: original } = info.snapshot
  assertString(key, "key")
  if (
    key.length > limits.maxSourceLength ||
    !isJsxName(key) ||
    isReservedProp(key)
  ) {
    throw makeError("INVALID_INPUT", "Expected an editable JSX attribute name.")
  }
  const attr = info.attributes.get(key)
  if (
    element.propEditsBlocked ||
    (attr !== undefined && attr.literal === undefined)
  ) {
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
    if (!attr) {
      return editResult(source, original, info)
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
  const target = elements[info.index]
  const updated = target && elementSources.get(target)!.attributes.get(key)
  if (
    elements.length !== original.length ||
    target?.start !== element.start ||
    target.name !== element.name ||
    (value === undefined
      ? updated !== undefined
      : !Object.is(updated?.literal?.value, value))
  ) {
    throw makeError(
      "INVALID_INPUT",
      "The JSX attribute edit did not round-trip."
    )
  }
  return editResult(result, elements, info)
}

/** Rename the opening and closing tags of a named element in its source snapshot. */
function renameElement(element: JsxElement, name: string): JsxEdit {
  const info = requireElement(element)
  const { snapshot, index, nameStart, nameEnd, closing } = info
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
    updated.length !== snapshot.elements.length ||
    updated[index]?.name !== name ||
    updated[index]?.start !== element.start
  ) {
    throw makeError("INVALID_INPUT", "The JSX tag rename did not round-trip.")
  }
  return editResult(result, updated, info)
}

/** Replace an element in its source snapshot with exactly one complete named JSX element. */
function replaceElement(element: JsxElement, jsx: string): JsxEdit {
  const info = requireElement(element)
  const { source, limits, elements: original } = info.snapshot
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
    elements.length - elementSources.get(target)!.after !==
      original.length - info.after
  ) {
    throw makeError("INVALID_INPUT", "Expected exactly one named JSX element.")
  }
  return editResult(result, elements, info, "replaced")
}

/** Remove a direct JSX child in its source snapshot, preserving all neighboring text children. */
function removeElement(element: JsxElement): JsxEdit {
  const info = requireElement(element)
  if (element.removeBlocked === "not-direct-child") {
    throw makeError("INVALID_INPUT", "Only direct JSX children can be removed.")
  }
  if (element.removeBlocked === "adjacent-text") {
    throw makeError(
      "INVALID_INPUT",
      "Removing this child would change adjacent JSX text."
    )
  }
  const { source, limits, elements: original } = info.snapshot
  const result = source.slice(0, element.start) + source.slice(element.end)
  const elements = inspectJsx(result, { jsx: true, limits })
  if (elements.length !== original.length - (info.after - info.index)) {
    throw makeError(
      "INVALID_INPUT",
      "The JSX child removal did not round-trip."
    )
  }
  return editResult(result, elements, info, "removed")
}

export {
  compilePreview,
  declarationPrefixLength,
  jsxElements,
  removeElement,
  renameElement,
  replaceElement,
  replaceLiteral,
  setLiteralProp,
}
export type { JsxAttribute, JsxEdit, JsxElement, JsxLiteral, PreviewOptions }
