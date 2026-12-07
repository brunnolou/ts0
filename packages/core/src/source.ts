import { bind } from "./bind.js"
import {
  assertNotActiveGuest,
  createProgram,
  readCompileInputs,
  readLiteralValue,
  readPreviewInputs,
} from "./boundary.js"
import {
  computeSpan,
  HARD_LIMITS,
  isTrojanSource,
  makeError,
} from "./errors.js"
import type {
  CompileOptions,
  PreviewOptions,
  Program,
  SourceSpan,
} from "./errors.js"
import { parse, parsePrefix } from "./parse.js"
import { scan, scanPrefix } from "./scan.js"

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
  const { limits, imports, implicit, jsx, jsxFallback } = readPreviewInputs(
    source,
    options
  )
  const scanned = scan(source, limits, jsx)
  const parsed = parse(source, scanned, limits, jsx)
  const bound = bind(
    source,
    parsed,
    imports.allowed,
    implicit,
    imports.jsx,
    jsxFallback
  )
  return createProgram(source, bound, limits, imports)
}

type LiteralValue = string | number | boolean | null
type JsxLiteral = {
  readonly element: SourceSpan & { readonly name: string }
  readonly value: LiteralValue
  readonly start: number
  readonly end: number
} & (
  | { readonly kind: "prop"; readonly key: string }
  | { readonly kind: "child"; readonly key?: never }
)

// Each literal remembers the source it was read from, so a host passes back
// only the literal and never supplies positions.
const literalSources = new WeakMap<JsxLiteral, string>()

/** Collects literal JSX positions from a complete source, without binding it. Pass `{ jsx: true }` for TSX. */
function jsxLiterals(
  source: string,
  options?: Pick<CompileOptions, "jsx" | "limits">
): readonly JsxLiteral[] {
  const { limits, jsx } = readCompileInputs(source, options)
  const scanned = scan(source, limits, jsx)
  const literals: JsxLiteral[] = []
  let previous = 0
  let line = 1
  let column = 1
  parse(source, scanned, limits, jsx, (name, offset) => {
    // Opening tags arrive in source order. Visit each intervening character once.
    const delta = computeSpan(source.slice(previous, offset), offset - previous)
    line += delta.line - 1
    column = delta.column + (delta.line === 1 ? column - 1 : 0)
    previous = offset
    const element = Object.freeze({ name, line, column })
    return (value, start, end, key) => {
      const position =
        key === undefined
          ? { kind: "child" as const }
          : { kind: "prop" as const, key }
      const literal = Object.freeze({ element, ...position, value, start, end })
      literalSources.set(literal, source)
      literals.push(literal)
    }
  })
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
  const source = literalSources.get(literal)
  if (source === undefined) {
    throw makeError(
      "INVALID_INPUT",
      "Pass a literal that jsxLiterals returned."
    )
  }
  const written = readLiteralValue(value)
  const { start, end, kind } = literal
  const replacement = writeLiteral(source.slice(start, end), kind, written)
  const result = source.slice(0, start) + replacement + source.slice(end)
  const { limits, jsx } = readCompileInputs(result, {
    jsx: true,
    limits: { maxSourceLength: HARD_LIMITS.maxSourceLength },
  })
  parse(result, scan(result, limits, jsx), limits, jsx)
  return result
}

export { compilePreview, declarationPrefixLength, jsxLiterals, replaceLiteral }
export type { JsxLiteral, PreviewOptions }
