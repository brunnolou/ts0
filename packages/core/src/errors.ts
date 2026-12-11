/** JSON-compatible data exchanged across the ts0 boundary. @experimental */
type Data =
  | null
  | boolean
  | number
  | string
  | readonly Data[]
  | { readonly [key: string]: Data }

/** Top-level argument or return value accepted across `Program.call` and `HostFn`. @experimental */
type Arg = Data | undefined

/** Per-call resource consumption and configured ceilings. @experimental */
type CallMetrics = {
  readonly fuelUsed: number
  readonly maxFuel: number
  readonly peakMemory: number
  readonly maxMemory: number
}

/** Guest return value with execution metrics. @experimental */
type CallResult = {
  readonly value: Arg
  readonly metrics: CallMetrics
}

/** Resource limits controlling compilation and execution. @experimental */
type Limits = {
  readonly maxSourceLength?: number
  readonly maxFuel?: number
  readonly maxMemory?: number
}

/** Trusted synchronous host function callable via ts0 `import`s. @experimental */
type HostFn = (...args: readonly Arg[]) => Data | void

/** Options accepted by `compile`. @experimental */
type CompileOptions = {
  readonly jsx?: boolean
  /** Record active guest JSX calls, nearest first. Requires JSX and charges one memory unit per guest JSX call. */
  readonly jsxCallSites?: boolean
  /** String imports are JSX-only bindings whose value becomes the descriptor type. */
  readonly imports?: Readonly<
    Record<string, Readonly<Record<string, HostFn | string>>>
  >
  /** Exact module specifiers mapped to synchronous guest source. */
  readonly modules?: Readonly<Record<string, string>>
  readonly implicitImports?: Readonly<Record<string, readonly string[]>>
  readonly limits?: Limits
}

/** Options accepted by `compilePreview`. @experimental */
type PreviewOptions = CompileOptions & {
  /**
   * Element type for a capitalized JSX tag whose name, or member root, resolves
   * to nothing. Such a tag becomes an element with no props or children, and
   * its attributes and children are not evaluated. Requires `jsx: true`.
   */
  readonly jsxFallback?: string
}

/** Static host import referenced by a compiled module. @experimental */
type ImportRef = {
  readonly module: string
  readonly name: string
}

type ImportBinding = {
  readonly kind: "import"
  readonly module: string
  readonly imported: string
}

/** JSX element types by module and their program-scoped identity. */
type JsxImports = {
  readonly types: ReadonlyMap<string, ReadonlyMap<string, string>>
  readonly callSites: boolean
}

type ModuleSource = { readonly text: string; readonly module: string }
type DiagnosticSource = string | ModuleSource

type JsxCall = {
  readonly parent?: JsxCall
  span?: SourceSpan
  readonly source: DiagnosticSource
  readonly offset: number
}

type JsxSite = {
  readonly source: DiagnosticSource
  /** The owning program's JSX imports, compared by reference. */
  readonly jsx: JsxImports
  readonly call?: JsxCall
  readonly offset: number
  readonly type?: string
}

/** Compiled ts0 module exposing named exports and static import dependencies. @experimental */
type Program = {
  /** Sorted keys of transitively imported guest modules. */
  readonly modules: readonly string[]
  readonly exports: readonly string[]
  readonly imports: readonly ImportRef[]
  call(exportName: string, args?: readonly Arg[]): Arg
  callWithMetrics(exportName: string, args?: readonly Arg[]): CallResult
  /** Opening tag and active guest JSX calls at creation, nearest caller first. */
  jsxElementSpan(value: object): JsxElementSpan | undefined
}

/** Opening tag that created a JSX element record. */
type JsxElementSpan = SourceSpan & {
  /** Guest JSX invocations active at creation, nearest first. Forwarded children keep their own origin. */
  readonly callSites?: readonly SourceSpan[]
}

/** 1-based point source location (`{ line, column }`) where a ts0 error occurred. @experimental */
type SourceSpan = {
  /** Exact specifier for a library location. Absent for the entry. */
  readonly module?: string
  readonly line: number
  readonly column: number
}

/** Closed set of diagnostic codes thrown by `Ts0Error`. @experimental */
type Ts0ErrorCode =
  | "INVALID_INPUT"
  | "INVALID_LIMIT"
  | "SOURCE_LIMIT"
  | "TOKEN_LIMIT"
  | "SLOT_LIMIT"
  | "SYNTAX_ERROR"
  | "DISALLOWED_SYNTAX"
  | "ASI_HAZARD"
  | "TROJAN_SOURCE"
  | "UNSUPPORTED_TYPE"
  | "DEPTH_LIMIT"
  | "UNKNOWN_IDENTIFIER"
  | "ARITY_MISMATCH"
  | "DUPLICATE_BINDING"
  | "CONST_REASSIGN"
  | "CLOSURE_MUTATION"
  | "IMPORT_CYCLE"
  | "UNKNOWN_IMPORT"
  | "IMPORT_NOT_VALUE"
  | "NON_CONSTANT_INIT"
  | "MISSING_EXPORT"
  | "FUEL_EXCEEDED"
  | "MEMORY_LIMIT"
  | "EFFECT_LIMIT"
  | "STACK_OVERFLOW"
  | "REENTRY_FORBIDDEN"
  | "TYPE_ERROR"
  | "RANGE_ERROR"
  | "DISALLOWED_CALL"
  | "DISALLOWED_METHOD"
  | "UNSAFE_DATA"
  | "NON_FINITE_NUMBER"
  | "PROMISE_FORBIDDEN"
  | "CYCLE_DETECTED"
  | "RESERVED_KEY"
  | "INTERNAL_ERROR"

/** Coarse classification derived from `Ts0ErrorCode` for host handling and telemetry. @experimental */
type Ts0ErrorCategory =
  | "input"
  | "syntax"
  | "type"
  | "binding"
  | "capability"
  | "limit"
  | "runtime"
  | "unsafe-data"
  | "internal"

const ERROR_CATEGORIES: Readonly<Record<Ts0ErrorCode, Ts0ErrorCategory>> = {
  INVALID_INPUT: "input",
  INVALID_LIMIT: "input",
  SOURCE_LIMIT: "limit",
  TOKEN_LIMIT: "limit",
  SLOT_LIMIT: "limit",
  DEPTH_LIMIT: "limit",
  FUEL_EXCEEDED: "limit",
  MEMORY_LIMIT: "limit",
  EFFECT_LIMIT: "limit",
  STACK_OVERFLOW: "limit",
  SYNTAX_ERROR: "syntax",
  DISALLOWED_SYNTAX: "syntax",
  ASI_HAZARD: "syntax",
  TROJAN_SOURCE: "syntax",
  UNSUPPORTED_TYPE: "type",
  UNKNOWN_IDENTIFIER: "binding",
  ARITY_MISMATCH: "binding",
  DUPLICATE_BINDING: "binding",
  CONST_REASSIGN: "binding",
  CLOSURE_MUTATION: "binding",
  NON_CONSTANT_INIT: "binding",
  MISSING_EXPORT: "binding",
  IMPORT_CYCLE: "binding",
  UNKNOWN_IMPORT: "capability",
  IMPORT_NOT_VALUE: "capability",
  REENTRY_FORBIDDEN: "capability",
  TYPE_ERROR: "runtime",
  RANGE_ERROR: "runtime",
  DISALLOWED_CALL: "runtime",
  DISALLOWED_METHOD: "runtime",
  UNSAFE_DATA: "unsafe-data",
  NON_FINITE_NUMBER: "unsafe-data",
  PROMISE_FORBIDDEN: "unsafe-data",
  CYCLE_DETECTED: "unsafe-data",
  RESERVED_KEY: "unsafe-data",
  INTERNAL_ERROR: "internal",
}

/** Derives the coarse `Ts0ErrorCategory` for a `Ts0ErrorCode`. */
function errorCategory(code: Ts0ErrorCode): Ts0ErrorCategory {
  return ERROR_CATEGORIES[code]
}

/** Normalized resource limits derived after validation. @experimental */
type ResolvedLimits = {
  readonly maxSourceLength: number
  readonly maxTokens: number
  readonly maxNodes: number
  readonly maxFuel: number
  readonly maxMemory: number
}

/** Error thrown on invalid source, disallowed syntax, resource exhaustion, or unsafe data. @experimental */
class Ts0Error extends Error {
  readonly code: Ts0ErrorCode
  readonly category: Ts0ErrorCategory
  readonly span?: SourceSpan
  readonly phase?: "guest-result"

  constructor(
    code: Ts0ErrorCode,
    message: string,
    span?: SourceSpan,
    phase?: Ts0Error["phase"]
  ) {
    super(message)
    this.name = "Ts0Error"
    this.code = code
    this.category = ERROR_CATEGORIES[code]
    if (span) {
      this.span = span
    }
    if (phase !== undefined) {
      this.phase = phase
    }
  }
}

const DEFAULT_LIMITS = {
  maxSourceLength: 65_536,
  maxFuel: 100_000,
  maxMemory: 65_536,
} as const

const HARD_LIMITS = {
  maxSourceLength: 262_144,
  maxFuel: 1_000_000,
  maxMemory: 524_288,
} as const

const MAX_STACK_HEIGHT = 256
const MAX_SLOTS = 65_536
const MAX_VALUE_DEPTH = 48
const MAX_AST_DEPTH = 48

function validateLimitField(
  value: number | undefined,
  fallback: number,
  hardMax: number,
  name: string
): number {
  if (value === undefined) {
    return fallback
  }
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > hardMax
  ) {
    throw new Ts0Error(
      "INVALID_LIMIT",
      `Limit "${name}" must be an integer between 1 and ${hardMax}.`
    )
  }
  return value
}

/** Validates and resolves `Limits` against hard engine ceilings without clamping. */
function resolveLimits(limits?: Limits): ResolvedLimits {
  if (limits !== undefined) {
    if (
      typeof limits !== "object" ||
      limits === null ||
      Array.isArray(limits)
    ) {
      throw new Ts0Error("INVALID_LIMIT", "limits must be a plain object.")
    }
  }
  const maxSourceLength = validateLimitField(
    limits?.maxSourceLength,
    DEFAULT_LIMITS.maxSourceLength,
    HARD_LIMITS.maxSourceLength,
    "maxSourceLength"
  )
  const maxFuel = validateLimitField(
    limits?.maxFuel,
    DEFAULT_LIMITS.maxFuel,
    HARD_LIMITS.maxFuel,
    "maxFuel"
  )
  const maxMemory = validateLimitField(
    limits?.maxMemory,
    DEFAULT_LIMITS.maxMemory,
    HARD_LIMITS.maxMemory,
    "maxMemory"
  )
  return {
    maxSourceLength,
    maxTokens: Math.max(256, maxSourceLength * 2),
    maxNodes: Math.max(256, maxSourceLength * 2),
    maxFuel,
    maxMemory,
  }
}

/** Computes a 1-based `{ line, column }` point location lazily from a source offset. */
function computeSpan(origin: DiagnosticSource, offset: number): SourceSpan {
  const source = typeof origin === "string" ? origin : origin.text
  const limit = Math.max(0, Math.min(offset, source.length))
  let line = 1
  let lineStart = 0
  for (let i = 0; i < limit; i++) {
    const ch = source.charCodeAt(i)
    if (ch === 10 || ch === 0x2028 || ch === 0x2029) {
      line += 1
      lineStart = i + 1
    } else if (ch === 13) {
      if (i + 1 < limit && source.charCodeAt(i + 1) === 10) {
        i += 1
      }
      line += 1
      lineStart = i + 1
    }
  }
  return {
    ...(typeof origin !== "string" && { module: origin.module }),
    line,
    column: limit - lineStart + 1,
  }
}

function isTrojanSource(c: number): boolean {
  return (
    (c >= 0x202a && c <= 0x202e) ||
    (c >= 0x2066 && c <= 0x2069) ||
    c === 0x200e ||
    c === 0x200f ||
    c === 0x061c
  )
}

/** Sanitizes an untrusted identifier for error messages and cuts it at 40 characters. */
function escapeErrorIdent(name: string): string {
  const escaped = name
    .slice(0, 41)
    .replace(/[\x00-\x1f\x7f\p{Cf}]/gu, (char) => {
      const hex = char.codePointAt(0)!.toString(16)
      return char < "\x80"
        ? `\\x${hex.padStart(2, "0")}`
        : hex.length < 5
          ? `\\u${hex.padStart(4, "0")}`
          : `\\u{${hex}}`
    })
  return escaped.length < 40 ? escaped : escaped.slice(0, 40) + "..."
}

/** Bounded edit distance for diagnostic suggestions, including transposed letters. */
function spellingDistance(left: string, right: string): number {
  const a = left.slice(0, 40).toLowerCase()
  const b = right.slice(0, 40).toLowerCase()
  let older: number[] = []
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i)
  let row: number[] = []
  for (let i = 1; i <= a.length; i++) {
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(
        row[j - 1]! + 1,
        previous[j]! + 1,
        previous[j - 1]! + Number(a[i - 1] !== b[j - 1])
      )
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        row[j] = Math.min(row[j]!, older[j - 2]! + 1)
      }
    }
    const spare = older
    older = previous
    previous = row
    row = spare
  }
  return previous[b.length]!
}

const IMMUTABLE_ARRAY =
  "Arrays are immutable; use map, filter or flatMap, or [...a, x] if small."

// Shared by the binder and the VM without crossing layer boundaries.
const ARRAY_METHOD_HINTS: ReadonlyMap<string, string> = new Map([
  ["push", IMMUTABLE_ARRAY],
  ["unshift", IMMUTABLE_ARRAY],
  ["pop", IMMUTABLE_ARRAY],
  ["shift", IMMUTABLE_ARRAY],
  ["forEach", "Use for...of."],
  ["sort", "Use toSorted() to return a new array."],
  ["reverse", "Use toReversed() to return a new array."],
  ["splice", "Use toSpliced() to return a new array."],
])

/** Constructs a `Ts0Error` with optional lazy source span calculation. */
function makeError(
  code: Ts0ErrorCode,
  message: string,
  source?: DiagnosticSource,
  offset?: number
): Ts0Error {
  const span =
    source !== undefined && offset !== undefined
      ? computeSpan(source, offset)
      : undefined
  return new Ts0Error(code, message, span)
}

export {
  ARRAY_METHOD_HINTS,
  computeSpan,
  DEFAULT_LIMITS,
  errorCategory,
  escapeErrorIdent,
  HARD_LIMITS,
  isTrojanSource,
  makeError,
  MAX_AST_DEPTH,
  MAX_SLOTS,
  MAX_STACK_HEIGHT,
  MAX_VALUE_DEPTH,
  resolveLimits,
  spellingDistance,
  Ts0Error,
}
export type {
  Arg,
  CallMetrics,
  CallResult,
  CompileOptions,
  Data,
  DiagnosticSource,
  ModuleSource,
  HostFn,
  ImportBinding,
  ImportRef,
  JsxCall,
  JsxImports,
  JsxElementSpan,
  JsxSite,
  Limits,
  PreviewOptions,
  Program,
  ResolvedLimits,
  SourceSpan,
  Ts0ErrorCategory,
  Ts0ErrorCode,
}
