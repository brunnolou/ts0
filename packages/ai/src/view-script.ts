import type { Arg, CallMetrics, Data, Limits, SourceSpan } from "@ts0/core"
import { compileAsync } from "@ts0/core/async"
import type { Effect, TaskMetrics } from "@ts0/core/async"
import { jsxElements } from "@ts0/core/source"
import type { JsxElement } from "@ts0/core/source"
import { compileTsxView, formatRenderError } from "@ts0/react"
import type {
  Action,
  Catalog,
  Command,
  CompiledTsxView,
  ReactRegistry,
  RenderErrorInfo,
  ValidatedTreeNode,
} from "@ts0/react"
import type { JSONValue, Tool, ToolSet } from "ai"
import { z } from "zod"
import { createTs0ViewTools } from "./react.js"
import type { Ts0ViewToolsOptions } from "./react.js"
import {
  callArgs,
  entryExport,
  resultLimit,
  runError,
  runFailure,
  runInput,
  runResult,
} from "./run-tool.js"
import {
  applyElementEdit,
  commitFailure,
  componentList,
  computeStyles,
  ownModule,
  parseElementEdit,
  readFiles,
  readSnapshot,
  replaceSourceSpan,
  sourceLines,
  toolFailure as failure,
  utf8Length,
} from "./source-tools.js"
import type { ViewDocument, ViewRefusal, ViewStyles } from "./source-tools.js"
import { viewToolSchemas } from "./view-tool-schemas.js"

type ViewScriptInput = {
  readonly source: string
  readonly exportName?: string
  readonly args?: readonly unknown[]
  readonly snippets?: Readonly<Record<string, string>>
}

type ImageMediaType = "image/webp" | "image/jpeg" | "image/png"

type CapturedImage = {
  readonly id: string
  readonly label?: string
  readonly mediaType: ImageMediaType
  /** Base64 without a `data:` prefix. */
  readonly data: string
  readonly width: number
  readonly height: number
  readonly skippedAssets?: number
}

type ViewScriptSuccess = {
  readonly ok: true
  readonly value?: Data
  readonly undefined?: true
  readonly budget: TaskMetrics
  /** True only when the host published the draft staged by `commit()`. */
  readonly committed: boolean
  readonly captures?: readonly CapturedImage[]
}

type ViewScriptFailure = {
  readonly ok: false
  /** A failed run never publishes the draft. */
  readonly committed: false
  readonly error: {
    readonly code: string
    readonly message: string
    readonly line: number
    readonly column: number
    readonly module?: string
  }
  readonly captures?: readonly CapturedImage[]
}

type ViewScriptOutput = ViewScriptSuccess | ViewScriptFailure

type ViewportSize = {
  readonly width: number
  readonly height: number
}

type SourceLocation = {
  readonly module?: string
  readonly line: number
  readonly column: number
  readonly expectedTag?: string
  readonly elementId?: string
  readonly callSite?: {
    readonly module?: string
    readonly line: number
    readonly column: number
    readonly expectedTag?: string
    readonly elementId?: string
  }
}

type LayoutIssueKind = "overflow-x" | "clipped" | "zero-size" | "overlap"

type Rect = {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

type LayoutIssue = {
  readonly kind: LayoutIssueKind
  readonly severity: "error" | "warning"
  readonly message: string
  readonly selector: string
  /** Names the element like a `query()` match. The preview root has none. */
  readonly instanceId?: string
  readonly rect: Rect
  readonly source?: SourceLocation
}

/** Each target is an `instanceId` from `query()` or a CSS selector. */
type InteractAction =
  | { readonly click: string; readonly text?: string }
  | { readonly type: string; readonly value: string; readonly clear?: boolean }
  | { readonly scroll: string; readonly top?: number; readonly left?: number }
  | { readonly key: string; readonly target?: string }
  | { readonly dispatch: Action }

type PreviewFailure = {
  readonly ok: false
  readonly error: { readonly code: string; readonly message: string }
}

type QueryMatch = {
  /** Names this element until the next render. */
  readonly instanceId: string
  readonly tag: string
  readonly text: string
  readonly visible: boolean
  readonly rect: Rect
  readonly source?: SourceLocation
}

type PreviewSession = {
  mount(input: {
    readonly view: CompiledTsxView
    readonly data?: Arg
    readonly viewport?: ViewportSize
    readonly state?: Data
    /** Replaces the adapter's components for this mount. */
    readonly components?: ReactRegistry
    /** CSS for each render, applied to the preview document. */
    readonly styles?: ViewStyles
    /** Maps a rendered element's opening-tag span to its script element ID. */
    readonly resolveElementId?: (span: SourceSpan) => string | undefined
    readonly signal?: AbortSignal
  }): Promise<
    | {
        readonly ok: true
        readonly viewport: ViewportSize
        readonly state?: Data
        readonly errors: readonly RenderErrorInfo[]
      }
    | { readonly ok: false; readonly error: RenderErrorInfo }
    | PreviewFailure
  >

  auditLayout(opts?: {
    readonly maxIssues?: number
    readonly maxAuditNodes?: number
    readonly signal?: AbortSignal
  }): Promise<{
    readonly ok: true
    readonly viewport: ViewportSize
    readonly issues: readonly LayoutIssue[]
    readonly truncated?: true
  }>

  interact(
    action: InteractAction,
    signal?: AbortSignal
  ): Promise<{
    readonly ok: boolean
    readonly state?: Data
    readonly stateChanged?: boolean
    readonly commands: readonly Command[]
    readonly errors: readonly RenderErrorInfo[]
    readonly error?: { readonly code: string; readonly message: string }
  }>

  query(
    selector: string,
    opts?: { readonly limit?: number }
  ): Promise<
    | {
        readonly ok: true
        readonly count: number
        readonly matches: readonly QueryMatch[]
      }
    | PreviewFailure
  >

  capture(opts?: {
    readonly label?: string
    readonly dpr?: number
    readonly format?: "webp" | "jpeg" | "png"
    readonly quality?: number
    readonly signal?: AbortSignal
  }): Promise<
    { readonly ok: true; readonly image: CapturedImage } | PreviewFailure
  >

  dispose(): Promise<void> | void
}

type PreviewAdapter = {
  createSession(): PreviewSession | Promise<PreviewSession>
}

type ViewFiles = {
  readonly source: string
  readonly modules?: Readonly<Record<string, string>>
}

type CompiledDraftView = {
  readonly view: CompiledTsxView
  /** Components for this compile. Defaults to the preview adapter's. */
  readonly components?: ReactRegistry
  /**
   * CSS for each rendered tree of this compile. `diagnostics()` and
   * `commit()` report its refusal; the preview applies it after each render.
   */
  readonly styles?: ViewStyles
}

type CaptureLimits = {
  /** Defaults to 4. */
  readonly maxCaptures?: number
  /** Total base64 length across captures. Defaults to 512 KiB. */
  readonly maxCaptureBytes?: number
}

type ModelOutputLimits = CaptureLimits & {
  /**
   * UTF-8 bytes of the run result without `committed` and captures, as the
   * script tool measures it. Defaults to 64 KiB.
   */
  readonly maxResultBytes?: number
}

type Ts0ViewScriptToolsOptions = CaptureLimits & {
  readonly catalog: Catalog
  readonly data?: Arg
  readonly limits?: Limits
  readonly document?: ViewDocument
  readonly preview?: PreviewAdapter
  /**
   * Describes the preview API for browser-owned runs without an adapter.
   * Defaults to `preview !== undefined`.
   */
  readonly hasPreview?: boolean
  readonly toolName?: string
  readonly componentNotes?: readonly string[]
  readonly maxResultBytes?: number
  /** Total UTF-8 bytes across snippet names and texts. Defaults to 256 KiB. */
  readonly maxSnippetBytes?: number
  readonly maxCheckpoints?: number
  /** Total UTF-8 bytes across the draft's files. Defaults to 256 KiB. */
  readonly maxDraftBytes?: number
  /** Distinct draft compilations per run. Defaults to 12. */
  readonly maxEvaluations?: number
  /** Wall-clock deadline per run. */
  readonly maxDurationMs?: number
  /** Defaults to `compileTsxView` with the catalog, limits and call sites. */
  readonly compileView?: (files: ViewFiles) => CompiledDraftView
  readonly guestReference?: string
}

type Ts0ViewAuthoringToolsOptions = Omit<Ts0ViewToolsOptions, "compileView"> &
  Omit<Ts0ViewScriptToolsOptions, "toolName"> & {
    readonly scriptToolName?: string
  }

type ToolResultOutput = Awaited<
  ReturnType<NonNullable<Tool<unknown, unknown>["toModelOutput"]>>
>

type Files = { source: string; modules?: Record<string, string> }
type Inspection = {
  elements: readonly JsxElement[]
  handles: Map<string, JsxElement>
}
type Evaluation = {
  readonly compiled?: CompiledDraftView
  readonly tree?: ValidatedTreeNode
  readonly budget?: CallMetrics
  readonly error?: ReturnType<typeof renderError>
  /** The styles hook's refusal of the tree, run on first use. */
  refusal?: Promise<ViewRefusal | undefined>
}

const scriptInput = runInput.extend({
  snippets: z.record(z.string(), z.string().max(100_000)).optional(),
})
const sourceText = z.string().max(100_000)
const listInput = z.strictObject({
  module: z.string().optional(),
  tag: z.string().min(1).optional(),
})
const elementInput = viewToolSchemas.edit_element.inputSchema
  .partial({ line: true, expected_tag: true })
  .extend({ elementId: z.string().min(1).optional() })
  .refine(
    ({ elementId, line }) => elementId !== undefined || line !== undefined,
    "Pass elementId or line."
  )
const reservedModules = new Set(["__proto__", "constructor", "prototype"])
const moduleName = z
  .string()
  .min(1)
  .max(200)
  .refine(
    (name) => !reservedModules.has(name) && !/[\u0000-\u001f\u007f]/.test(name),
    "Module names cannot be __proto__, constructor or prototype, or contain control characters."
  )
const writeInput = z.strictObject({
  module: moduleName.optional(),
  source: sourceText,
})
const searchInput = z.strictObject({
  query: z.string().min(1).max(1_000),
  module: z.string().optional(),
  caseSensitive: z.boolean().optional(),
})
const viewport = z.strictObject({
  width: z.number().int().positive().max(10_000),
  height: z.number().int().positive().max(10_000),
})
const mountInput = z.strictObject({
  viewport: viewport.optional(),
  state: z.unknown().optional(),
})
const auditInput = z.strictObject({
  maxIssues: z.number().int().positive().max(200).optional(),
})
const selector = z.string().min(1).max(500)
const offset = z.number().finite()
const interactInput = z.union([
  z.strictObject({ click: selector, text: z.string().max(1_000).optional() }),
  z.strictObject({
    type: selector,
    value: z.string().max(10_000),
    clear: z.boolean().optional(),
  }),
  z.strictObject({
    scroll: selector,
    top: offset.optional(),
    left: offset.optional(),
  }),
  z.strictObject({
    key: z.string().min(1).max(100),
    target: selector.optional(),
  }),
  z.strictObject({
    dispatch: z.strictObject({
      type: z.string().min(1),
      payload: z.unknown().optional(),
      value: z.unknown().optional(),
    }),
  }),
])
const queryInput = z.strictObject({
  limit: z.number().int().positive().max(200).optional(),
})
const captureInput = z.strictObject({
  label: z.string().max(200).optional(),
  dpr: z.number().positive().max(4).optional(),
  format: z.enum(["webp", "jpeg", "png"]).optional(),
  quality: z.number().min(0).max(1).optional(),
})
const maxSearchMatches = 50
const maxModules = 64
const maxImageSide = 8192
const base64 = /^[A-Za-z0-9+/]*={0,2}$/
const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
// JPEG start-of-frame markers, which carry the image size.
const jpegFrames = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
])
const invalidOutput = {
  ok: false,
  committed: false,
  error: {
    code: "INVALID_TOOL_OUTPUT",
    message: "Invalid view script output.",
    line: 1,
    column: 1,
  },
} as const

function scriptFailure(code: string, message: string): ViewScriptFailure {
  return { ...runFailure(code, message), committed: false }
}

function parsed<T>(schema: z.ZodType<T>, input: unknown) {
  const result = schema.safeParse(input)
  return result.success
    ? ({ ok: true, data: result.data } as const)
    : failure("INVALID_TOOL_INPUT", result.error.message)
}

function renderError(error: unknown) {
  const { code, message, span } = formatRenderError(error)
  return { code, message, line: 1, column: 1, ...span }
}

function count(name: string, value: number | undefined, fallback: number) {
  const limit = value ?? fallback
  if (!Number.isSafeInteger(limit) || limit < 0) {
    throw new RangeError(`${name} must be a nonnegative safe integer.`)
  }
  return limit
}

// Host adapter replies cross into the guest as plain JSON data.
function plainData(value: unknown): Data {
  return JSON.parse(JSON.stringify(value) ?? "null") as Data
}

function utf8Bytes({ source, modules }: Files) {
  let total = utf8Length(source)
  for (const text of Object.values(modules ?? {})) {
    total += utf8Length(text)
  }
  return total
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function side(value: unknown) {
  return (
    Number.isSafeInteger(value) &&
    0 < Number(value) &&
    Number(value) <= maxImageSide
  )
}

function ascii(bytes: Uint8Array, at: number, length: number) {
  return String.fromCharCode(...bytes.subarray(at, at + length))
}

function u16be(bytes: Uint8Array, at: number) {
  return (bytes[at]! << 8) | bytes[at + 1]!
}

function u32be(bytes: Uint8Array, at: number) {
  return (u16be(bytes, at) * 0x10000 + u16be(bytes, at + 2)) >>> 0
}

function u24le(bytes: Uint8Array, at: number) {
  return bytes[at]! | (bytes[at + 1]! << 8) | (bytes[at + 2]! << 16)
}

function u32le(bytes: Uint8Array, at: number) {
  return (u24le(bytes, at) + bytes[at + 3]! * 0x1000000) >>> 0
}

type Size = { readonly width: number; readonly height: number }

// The IHDR size of a PNG whose chunks run intact from IHDR through IDAT to IEND.
function pngSize(bytes: Uint8Array): Size | undefined {
  if (!pngSignature.every((byte, index) => bytes[index] === byte)) {
    return undefined
  }
  let size: Size | undefined
  let hasIdat = false
  for (let at = 8; at + 12 <= bytes.length;) {
    const length = u32be(bytes, at)
    const type = ascii(bytes, at + 4, 4)
    if (at + 12 + length > bytes.length) {
      return undefined
    }
    if (!size) {
      if (type !== "IHDR" || length !== 13) {
        return undefined
      }
      size = { width: u32be(bytes, at + 8), height: u32be(bytes, at + 12) }
    } else if (type === "IDAT") {
      if (length > 0) {
        hasIdat = true
      }
    } else if (type === "IEND") {
      return length === 0 && hasIdat ? size : undefined
    }
    at += 12 + length
  }
  return undefined
}

// The frame size of a JPEG whose segments run intact from SOI through SOS to EOI.
function jpegSize(bytes: Uint8Array): Size | undefined {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return undefined
  }
  let size: Size | undefined
  let hasScan = false
  let at = 2
  while (at < bytes.length) {
    if (bytes[at] !== 0xff) {
      return undefined
    }
    while (bytes[at] === 0xff) {
      at++
    }
    if (at >= bytes.length) {
      return undefined
    }
    const marker = bytes[at++]!
    if (marker === 0xd9) {
      return hasScan ? size : undefined
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      continue
    }
    if (at + 2 > bytes.length) {
      return undefined
    }
    const length = u16be(bytes, at)
    if (length < 2 || at + length > bytes.length) {
      return undefined
    }
    if (jpegFrames.has(marker)) {
      if (length < 7) {
        return undefined
      }
      size = { height: u16be(bytes, at + 3), width: u16be(bytes, at + 5) }
    }
    at += length
    if (marker === 0xda) {
      // Entropy-coded data runs to the next marker other than a stuffed
      // zero or a restart marker.
      const scanStart = at
      for (; at + 1 < bytes.length; at++) {
        const next = bytes[at + 1]!
        if (
          bytes[at] === 0xff &&
          next !== 0x00 &&
          !(next >= 0xd0 && next <= 0xd7)
        ) {
          break
        }
      }
      if (at + 1 >= bytes.length || at === scanStart) {
        return undefined
      }
      hasScan = true
    }
  }
  return undefined
}

// The size of a WebP with a valid VP8, VP8L or VP8X+image payload.
function webpSize(bytes: Uint8Array): Size | undefined {
  if (
    bytes.length < 20 ||
    ascii(bytes, 0, 4) !== "RIFF" ||
    ascii(bytes, 8, 4) !== "WEBP"
  ) {
    return undefined
  }
  const riff = u32le(bytes, 4)
  const riffEnd = riff + 8
  const length = u32le(bytes, 16)
  const at = 20
  if (riff < 12 || riffEnd > bytes.length || at + length > riffEnd) {
    return undefined
  }
  switch (ascii(bytes, 12, 4)) {
    case "VP8 ":
      return length >= 10 &&
        bytes[at + 3] === 0x9d &&
        bytes[at + 4] === 0x01 &&
        bytes[at + 5] === 0x2a
        ? {
            width: (bytes[at + 6]! | (bytes[at + 7]! << 8)) & 0x3fff,
            height: (bytes[at + 8]! | (bytes[at + 9]! << 8)) & 0x3fff,
          }
        : undefined
    case "VP8L": {
      if (length < 5 || bytes[at] !== 0x2f) {
        return undefined
      }
      const bits = u32le(bytes, at + 1)
      return {
        width: (bits & 0x3fff) + 1,
        height: ((bits >>> 14) & 0x3fff) + 1,
      }
    }
    case "VP8X": {
      if (length < 10) {
        return undefined
      }
      const size = {
        width: u24le(bytes, at + 4) + 1,
        height: u24le(bytes, at + 7) + 1,
      }
      let cursor = at + length + (length & 1)
      let hasPayload = false
      while (cursor + 8 <= riffEnd) {
        const chunkType = ascii(bytes, cursor, 4)
        const chunkLen = u32le(bytes, cursor + 4)
        const payloadAt = cursor + 8
        if (payloadAt + chunkLen > riffEnd) {
          return undefined
        }
        if (
          (chunkType === "VP8 " && chunkLen >= 10) ||
          (chunkType === "VP8L" && chunkLen >= 5) ||
          (chunkType === "ANMF" && chunkLen >= 16)
        ) {
          hasPayload = true
        }
        cursor = payloadAt + chunkLen + (chunkLen & 1)
      }
      return hasPayload ? size : undefined
    }
  }
  return undefined
}

const imageSizes: Record<
  ImageMediaType,
  (bytes: Uint8Array) => Size | undefined
> = {
  "image/png": pngSize,
  "image/jpeg": jpegSize,
  "image/webp": webpSize,
}

/**
 * An untrusted capture's image fields, if its base64 fits in `maxBytes` and
 * decodes to an intact image of its media type and claimed size.
 */
function imageOf(value: unknown, maxBytes: number) {
  if (!isRecord(value)) {
    return undefined
  }
  const { mediaType, data, width, height, skippedAssets } = value
  const sizeOf =
    typeof mediaType === "string" && Object.hasOwn(imageSizes, mediaType)
      ? imageSizes[mediaType as ImageMediaType]
      : undefined
  if (
    !sizeOf ||
    typeof data !== "string" ||
    data === "" ||
    data.length > maxBytes ||
    data.length % 4 !== 0 ||
    !base64.test(data) ||
    !side(width) ||
    !side(height) ||
    (skippedAssets !== undefined &&
      !(Number.isSafeInteger(skippedAssets) && Number(skippedAssets) >= 0))
  ) {
    return undefined
  }
  const binary = atob(data)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) {
    bytes[index] = binary.charCodeAt(index)
  }
  const size = sizeOf(bytes)
  if (!size || size.width !== width || size.height !== height) {
    return undefined
  }
  return {
    mediaType: mediaType as ImageMediaType,
    data,
    width: size.width,
    height: size.height,
    ...(skippedAssets !== undefined && {
      skippedAssets: skippedAssets as number,
    }),
  }
}

function captureLimits({ maxCaptures, maxCaptureBytes }: CaptureLimits = {}) {
  return {
    maxCaptures: count("maxCaptures", maxCaptures, 4),
    maxCaptureBytes: count("maxCaptureBytes", maxCaptureBytes, 512 * 1024),
  }
}

/**
 * Keeps only well-formed captures. It inspects at most `maxCaptures`
 * candidates, and each one's base64 counts toward `maxCaptureBytes` before it
 * is decoded, whether or not it is admitted.
 */
function admitCapturedImages(
  captures: unknown,
  limits?: CaptureLimits
): CapturedImage[] {
  const { maxCaptures, maxCaptureBytes } = captureLimits(limits)
  const admitted: CapturedImage[] = []
  let bytes = 0
  const candidates = Array.isArray(captures) ? captures : []
  for (const entry of candidates.slice(0, maxCaptures)) {
    if (!isRecord(entry)) {
      continue
    }
    const remaining = maxCaptureBytes - bytes
    if (typeof entry.data === "string") {
      bytes += entry.data.length
    }
    const { id, label } = entry
    if (
      typeof id !== "string" ||
      id === "" ||
      id.length > 200 ||
      (label !== undefined && (typeof label !== "string" || label.length > 200))
    ) {
      continue
    }
    const image = imageOf(entry, remaining)
    if (!image) {
      continue
    }
    admitted.push({ id, ...(label !== undefined && { label }), ...image })
  }
  return admitted
}

function monotonicNow() {
  return typeof performance !== "undefined" &&
    typeof performance.now === "function"
    ? performance.now()
    : Date.now()
}

type BoundedJson =
  | { readonly ok: true; readonly value: JSONValue; readonly bytes: number }
  | { readonly ok: false; readonly reason: "invalid" | "too-large" }

// Clones plain JSON while bounding UTF-8 output bytes without allocating huge strings.
function boundedJsonValue(
  input: unknown,
  maxBytes: number,
  maxDepth = 64
): BoundedJson {
  let bytes = 0
  function add(count: number) {
    bytes += count
    return bytes <= maxBytes
  }
  function walk(value: unknown, depth: number): JSONValue | symbol {
    if (depth > maxDepth) {
      return invalidJson
    }
    if (value === null) {
      return add(4) ? null : overBudget
    }
    switch (typeof value) {
      case "boolean":
        return add(value ? 4 : 5) ? value : overBudget
      case "number": {
        if (!Number.isFinite(value)) {
          return add(4) ? null : overBudget
        }
        return add(String(value).length) ? value : overBudget
      }
      case "string": {
        // Quick lower bound before escaping quotes/control chars.
        if (bytes + value.length + 2 > maxBytes) {
          return overBudget
        }
        return add(utf8Length(JSON.stringify(value))) ? value : overBudget
      }
      case "object": {
        if (Array.isArray(value)) {
          if (!add(2)) {
            return overBudget
          }
          const out: JSONValue[] = []
          for (let i = 0; i < value.length; i++) {
            if (i > 0 && !add(1)) {
              return overBudget
            }
            const item = value[i]
            if (
              item === undefined ||
              typeof item === "function" ||
              typeof item === "symbol"
            ) {
              if (!add(4)) {
                return overBudget
              }
              out.push(null)
              continue
            }
            const next = walk(item, depth + 1)
            if (typeof next === "symbol") {
              return next
            }
            out.push(next)
          }
          return out
        }
        const proto = Object.getPrototypeOf(value)
        if (proto !== Object.prototype && proto !== null) {
          return invalidJson
        }
        if (!add(2)) {
          return overBudget
        }
        const out: Record<string, JSONValue> = {}
        let count = 0
        for (const [key, entry] of Object.entries(value)) {
          // Assigning it to the clone would set the clone's prototype.
          if (key === "__proto__") {
            return invalidJson
          }
          if (
            entry === undefined ||
            typeof entry === "function" ||
            typeof entry === "symbol"
          ) {
            continue
          }
          if (count > 0 && !add(1)) {
            return overBudget
          }
          if (bytes + key.length + 3 > maxBytes) {
            return overBudget
          }
          if (!add(utf8Length(JSON.stringify(key)) + 1)) {
            return overBudget
          }
          const next = walk(entry, depth + 1)
          if (typeof next === "symbol") {
            return next
          }
          out[key] = next
          count++
        }
        return out
      }
      default:
        return invalidJson
    }
  }
  const cloned = walk(input, 0)
  if (cloned === overBudget) {
    return { ok: false, reason: "too-large" }
  }
  if (cloned === invalidJson) {
    return { ok: false, reason: "invalid" }
  }
  return { ok: true, value: cloned as JSONValue, bytes }
}

const invalidJson = Symbol("invalidJson")
const overBudget = Symbol("overBudget")

function taskMetrics(value: unknown): TaskMetrics | undefined {
  if (!isRecord(value)) {
    return undefined
  }
  const { fuelUsed, peakMemory, committedEffects } = value
  return [fuelUsed, peakMemory, committedEffects].every(
    (metric) => Number.isSafeInteger(metric) && Number(metric) >= 0
  )
    ? ({ fuelUsed, peakMemory, committedEffects } as TaskMetrics)
    : undefined
}

function scriptError(value: unknown): ViewScriptFailure["error"] | undefined {
  if (!isRecord(value)) {
    return undefined
  }
  const { code, message, line, column, module } = value
  return typeof code === "string" &&
    typeof message === "string" &&
    Number.isSafeInteger(line) &&
    Number.isSafeInteger(column) &&
    (module === undefined || typeof module === "string")
    ? {
        code,
        message,
        line: line as number,
        column: column as number,
        ...(module !== undefined && { module }),
      }
    : undefined
}

type ScriptSummaryResult =
  | {
      readonly ok: true
      readonly summary:
        | {
            readonly ok: true
            readonly committed: boolean
            readonly undefined: true
            readonly budget: TaskMetrics
          }
        | {
            readonly ok: true
            readonly committed: boolean
            readonly value: JSONValue
            readonly budget: TaskMetrics
          }
        | {
            readonly ok: false
            readonly committed: false
            readonly error: ViewScriptFailure["error"]
          }
    }
  | { readonly ok: false; readonly reason: "invalid" }
  | {
      readonly ok: false
      readonly reason: "too-large"
      readonly committed: boolean
    }

// The known fields of a script output, bounded before materializing large values.
function scriptSummary(output: unknown, maxBytes: number): ScriptSummaryResult {
  if (!isRecord(output)) {
    return { ok: false, reason: "invalid" }
  }
  const { ok, committed } = output
  if (ok === true && typeof committed === "boolean") {
    const budget = taskMetrics(output.budget)
    if (!budget) {
      return { ok: false, reason: "invalid" }
    }
    if (output.undefined !== undefined) {
      if (output.undefined !== true || Object.hasOwn(output, "value")) {
        return { ok: false, reason: "invalid" }
      }
      const summary = {
        ok: true as const,
        committed,
        undefined: true as const,
        budget,
      }
      const { committed: _committed, ...result } = summary
      return utf8Length(JSON.stringify(result)) > maxBytes
        ? { ok: false, reason: "too-large", committed }
        : { ok: true, summary }
    }
    if (!Object.hasOwn(output, "value")) {
      return { ok: false, reason: "invalid" }
    }
    const envelopeBytes = utf8Length(
      JSON.stringify({ ok: true, value: null, budget })
    )
    const remaining = maxBytes - (envelopeBytes - 4)
    if (remaining < 1) {
      return { ok: false, reason: "too-large", committed }
    }
    const bounded = boundedJsonValue(output.value, remaining)
    if (!bounded.ok) {
      return bounded.reason === "too-large"
        ? { ok: false, reason: "too-large", committed }
        : { ok: false, reason: "invalid" }
    }
    return {
      ok: true,
      summary: { ok, committed, value: bounded.value, budget },
    }
  }
  if (ok === false && committed === false) {
    const error = scriptError(output.error)
    if (!error) {
      return { ok: false, reason: "invalid" }
    }
    const summary = { ok: false as const, committed: false as const, error }
    const { committed: _committed, ...result } = summary
    return utf8Length(JSON.stringify(result)) > maxBytes
      ? { ok: false, reason: "too-large", committed: false }
      : { ok: true, summary }
  }
  return { ok: false, reason: "invalid" }
}

/**
 * Converts a `run_view_script` output, possibly sent back from a browser, into
 * model content. Only the known result fields pass. Admitted captures become
 * image parts and leave the JSON.
 */
function viewScriptToModelOutput(
  output: unknown,
  limits: ModelOutputLimits = {}
): ToolResultOutput {
  const maxBytes = resultLimit(limits.maxResultBytes)
  const checked = scriptSummary(output, maxBytes)
  if (!checked.ok) {
    if (checked.reason === "too-large") {
      // A published draft stays published, so `committed` keeps its value.
      return {
        type: "json",
        value: {
          ok: false,
          committed: checked.committed,
          error: {
            code: "RESULT_TOO_LARGE",
            message: `The view script result is too large; the limit is ${maxBytes} UTF-8 bytes.`,
            line: 1,
            column: 1,
          },
        },
      }
    }
    return { type: "json", value: invalidOutput }
  }
  const { summary } = checked
  const images = admitCapturedImages(
    (output as { captures?: unknown }).captures,
    limits
  )
  if (images.length === 0) {
    return { type: "json", value: summary }
  }
  const text = JSON.stringify({
    ...summary,
    captures: images.map(({ data: _data, ...meta }) => meta),
  })
  return {
    type: "content",
    value: [
      { type: "text", text },
      ...images.map(({ mediaType, data }) => ({
        type: "file" as const,
        mediaType,
        data: { type: "data" as const, data },
      })),
    ],
  }
}

function scriptInstructions(toolName: string, hasPreview: boolean) {
  const viewApi = [
    "read(input?)",
    "listComponents()",
    "getSnippet(name)",
    "listElements({ module?, tag? })",
    "editElement({ elementId | line, column?, expected_tag?, module?, action, ... })",
    "editView({ old_string, new_string, replace_all?, module? })",
    "writeModule({ module?, source })",
    "search({ query, module?, caseSensitive? })",
    "diagnostics()",
    "checkpoint(label?)",
    "restore(id)",
    "commit()",
  ]
  const previewApi = [
    "mount({ viewport?, state? })",
    "auditLayout({ maxIssues? })",
    "interact({ click, text? } | { type, value, clear? } | { scroll, top?, left? } | { key, target? } | { dispatch: action })",
    "query(selector, { limit? })",
    "capture({ label?, dpr?, format?, quality? })",
  ]
  return [
    `Use ${toolName} to run one bounded script over a draft of the view. Write \`export async function run() { ... }\` or \`export const run = async () => { ... }\`. Import effects with named imports only. Await each effect as its own statement in the task body, \`const r = await effect(...)\`, never inside callbacks, helpers or expressions. There is no try/catch and no Array.push; build arrays with spread. Each effect returns { ok: true, ... } or { ok: false, error: { code, message } }; check r.ok before continuing. Pass multi-line JSX through the snippets input and read it with getSnippet(name).`,
    `Import from "ts0:view": ${viewApi.join(", ")}. Edits change only the draft. diagnostics() reports errors in the draft view; a script error, such as a syntax error or an exhausted budget, fails the whole run instead. commit() checks the draft and stages it. The host publishes the staged draft once, after the script returns successfully; the result's committed field says whether the view changed. Use elementId values from listElements() for successive edits; an editView, writeModule or restore call invalidates them for the edited file.`,
    hasPreview &&
      `Import from "ts0:preview": ${previewApi.join(", ")}. Preview effects mount the current draft first whenever it changed; call mount() only to set a viewport or a starting state. query() returns an instanceId for each match; pass it as the click, type, scroll or key target when a selector matches several elements. Captures return to you as images beside the script result.`,
  ].filter((line): line is string => typeof line === "string")
}

function createTs0ViewScriptTools({
  catalog,
  data,
  limits,
  document,
  preview,
  hasPreview = preview !== undefined,
  toolName = "run_view_script",
  componentNotes = [],
  maxResultBytes,
  maxSnippetBytes,
  maxCaptures,
  maxCaptureBytes,
  maxCheckpoints,
  maxDraftBytes,
  maxEvaluations,
  maxDurationMs,
  compileView = ({ source, modules }) => ({
    view: compileTsxView(source, {
      catalog,
      limits,
      modules,
      jsxCallSites: true,
    }),
  }),
  guestReference = "Export View(data) and import catalog names from the provided module. For an interactive view, also export initialState(data) and reducer(state, action), then use View(data, state). Describe an action with { type, payload? }.",
}: Ts0ViewScriptToolsOptions) {
  if (!toolName) {
    throw new TypeError("The view script tool name must be nonempty.")
  }
  if (
    maxDurationMs !== undefined &&
    !(Number.isFinite(maxDurationMs) && maxDurationMs > 0)
  ) {
    throw new RangeError("maxDurationMs must be a positive finite number.")
  }
  const maxBytes = resultLimit(maxResultBytes)
  const captureBounds = captureLimits({ maxCaptures, maxCaptureBytes })
  const checkpointLimit = count("maxCheckpoints", maxCheckpoints, 20)
  const draftLimit = count("maxDraftBytes", maxDraftBytes, 256 * 1024)
  const evaluationLimit = count("maxEvaluations", maxEvaluations, 12)
  const snippetLimit = count("maxSnippetBytes", maxSnippetBytes, 256 * 1024)

  async function execute(
    name: string,
    input: unknown,
    target: ViewDocument | undefined = document,
    targetPreview: PreviewAdapter | undefined = preview,
    signal?: AbortSignal
  ): Promise<ViewScriptOutput> {
    const startedAt = monotonicNow()
    const deadline =
      maxDurationMs === undefined ? undefined : startedAt + maxDurationMs
    if (name !== toolName) {
      return scriptFailure("UNKNOWN_TOOL", "This tool is unavailable.")
    }
    // Check aggregate snippet size before parsing and copying into a Map.
    if (isRecord(input) && isRecord(input.snippets)) {
      let rawSnippetBytes = 0
      for (const [key, value] of Object.entries(input.snippets)) {
        if (typeof value === "string") {
          rawSnippetBytes += utf8Length(key) + utf8Length(value)
          if (rawSnippetBytes > snippetLimit) {
            return scriptFailure(
              "SNIPPETS_TOO_LARGE",
              `The snippets exceed the ${snippetLimit} UTF-8 byte limit.`
            )
          }
        }
      }
    }
    const request = scriptInput.safeParse(input)
    if (!request.success) {
      return scriptFailure("INVALID_TOOL_INPUT", request.error.message)
    }
    if (!target) {
      return scriptFailure("NO_DOCUMENT", "Supply the active view document.")
    }
    if (signal?.aborted) {
      return scriptFailure("TASK_ABORTED", "Task activation aborted.")
    }
    if (deadline !== undefined && monotonicNow() >= deadline) {
      return scriptFailure(
        "TIMEOUT",
        `The script exceeded its ${maxDurationMs} ms deadline.`
      )
    }
    const { source, exportName, args, snippets } = request.data
    const snippetTexts = new Map(Object.entries(snippets ?? {}))
    const captures: CapturedImage[] = []
    const turn: { session?: PreviewSession; closed: boolean } = {
      closed: false,
    }
    // The run aborts with the caller or at its deadline.
    const run = new AbortController()
    let timedOut = false
    const stop = () => run.abort(signal?.reason)
    signal?.addEventListener("abort", stop, { once: true })
    if (signal?.aborted) {
      stop()
    }
    const remainingMs =
      deadline === undefined
        ? undefined
        : Math.max(0, deadline - monotonicNow())
    const timer =
      remainingMs === undefined
        ? undefined
        : setTimeout(() => {
            timedOut = true
            run.abort()
          }, remainingMs)
    const runSignal = run.signal

    function attach<T extends object>(output: T) {
      return captures.length > 0 ? { ...output, captures } : output
    }

    function aborted() {
      return timedOut
        ? scriptFailure(
            "TIMEOUT",
            `The script exceeded its ${maxDurationMs} ms deadline.`
          )
        : scriptFailure("TASK_ABORTED", "Task activation aborted.")
    }

    try {
      const snapshot = await readSnapshot(target, runSignal)
      const baseRevision = snapshot.revision
      if (snapshot.modules) {
        const moduleNames = Object.keys(snapshot.modules)
        if (moduleNames.length > maxModules) {
          return scriptFailure(
            "MODULE_LIMIT",
            `A draft can hold at most ${maxModules} modules.`
          )
        }
        for (const mod of moduleNames) {
          if (!moduleName.safeParse(mod).success) {
            return scriptFailure(
              "INVALID_TOOL_INPUT",
              `Invalid module specifier ${JSON.stringify(mod)}.`
            )
          }
        }
      }
      let draft: Files = {
        source: snapshot.source,
        ...(snapshot.modules && { modules: { ...snapshot.modules } }),
      }
      const initialBytes = utf8Bytes(draft)
      if (initialBytes > draftLimit) {
        return scriptFailure(
          "DRAFT_TOO_LARGE",
          `The view is ${initialBytes} UTF-8 bytes; the draft limit is ${draftLimit}.`
        )
      }
      let draftVersion = 0
      let evaluated: { version: number; result: Evaluation } | undefined
      let evaluations = 0
      let mountedVersion: number | undefined
      // The first render error of the last mount or interaction.
      let renderFailure: { ok: false; error: Data } | undefined
      let lastViewport: ViewportSize | undefined
      let pendingCommit: Files | undefined
      const checkpoints = new Map<string, Files>()
      const inspections = new Map<string | undefined, Inspection>()
      const invalidatedIds = new Set<string>()
      let nextElement = 0
      let nextCheckpoint = 0
      let captureBytes = 0

      function clone({ source, modules }: Files): Files {
        return { source, ...(modules && { modules: { ...modules } }) }
      }

      function file(module: string | undefined) {
        return module === undefined
          ? draft.source
          : ownModule(draft.modules, module)
      }

      // Replaces the draft unless it would outgrow the byte limit.
      function update(next: Files) {
        const bytes = utf8Bytes(next)
        if (bytes > draftLimit) {
          return failure(
            "DRAFT_TOO_LARGE",
            `The draft would be ${bytes} UTF-8 bytes; the limit is ${draftLimit}.`
          )
        }
        draft = next
        draftVersion++
        return undefined
      }

      function setFile(module: string | undefined, text: string) {
        return update(
          module === undefined
            ? { ...draft, source: text }
            : { ...draft, modules: { ...draft.modules, [module]: text } }
        )
      }

      function invalidate(module: string | undefined) {
        for (const id of inspections.get(module)?.handles.keys() ?? []) {
          invalidatedIds.add(id)
        }
        inspections.delete(module)
      }

      function invalidateAll() {
        for (const module of [...inspections.keys()]) {
          invalidate(module)
        }
      }

      function inspect(module: string | undefined, text: string) {
        let inspection = inspections.get(module)
        if (!inspection) {
          inspection = {
            elements: jsxElements(text, { jsx: true, limits }),
            handles: new Map(),
          }
          inspections.set(module, inspection)
        }
        return inspection
      }

      // Returns each element's tracked ID, minting one for untracked elements.
      function track(inspection: Inspection, elements: readonly JsxElement[]) {
        const ids = new Map(
          [...inspection.handles].map(([id, element]) => [element, id])
        )
        return elements.map((element) => {
          let id = ids.get(element)
          if (id === undefined) {
            id = `el_${++nextElement}`
            inspection.handles.set(id, element)
          }
          return { id, element }
        })
      }

      function unknownModule() {
        return failure(
          "UNKNOWN_MODULE",
          "Read the entry outline for available modules."
        )
      }

      // Compiles and renders each draft version once.
      function evaluate() {
        if (evaluated?.version === draftVersion) {
          return evaluated.result
        }
        if (evaluations >= evaluationLimit) {
          return failure(
            "EVALUATION_LIMIT",
            `A script can compile at most ${evaluationLimit} distinct drafts.`
          )
        }
        evaluations++
        let result: Evaluation
        try {
          const compiled = compileView(clone(draft))
          const { view } = compiled
          try {
            const { tree, metrics } =
              view.initialState === undefined
                ? view.renderWithMetrics(data)
                : view.renderWithMetrics(data, view.initialState(data))
            result = { compiled, tree, budget: metrics }
          } catch (error) {
            result = { compiled, error: renderError(error) }
          }
        } catch (error) {
          result = { error: renderError(error) }
        }
        evaluated = { version: draftVersion, result }
        return result
      }

      // The draft's render error or style refusal. Styles run only with a hook.
      async function diagnose() {
        const result = evaluate()
        if ("ok" in result) {
          return result
        }
        if (result.error) {
          return { ok: true as const, errors: [result.error] }
        }
        const { compiled, tree } = result
        if (compiled?.styles) {
          result.refusal ??= computeStyles(compiled.styles, tree!).then(
            (css) => (typeof css === "string" ? undefined : css)
          )
          const refusal = await result.refusal
          if (refusal) {
            return { ok: true as const, errors: [refusal] }
          }
        }
        return { ok: true as const, errors: [], budget: result.budget! }
      }

      function listElements(input: unknown) {
        const request = parsed(listInput, input ?? {})
        if (!request.ok) {
          return request
        }
        const { module, tag } = request.data
        const text = file(module)
        if (text === undefined) {
          return unknownModule()
        }
        const inspection = inspect(module, text)
        const elements = inspection.elements.filter(
          (element) => tag === undefined || element.name === tag
        )
        return {
          ok: true as const,
          elements: track(inspection, elements).map(({ id, element }) => ({
            elementId: id,
            name: element.name,
            line: element.line,
            column: element.column,
            endLine: element.endLine,
            attributes: element.attributes,
            ...(element.propEditsBlocked && {
              propEditsBlocked: element.propEditsBlocked,
            }),
            ...(element.removeBlocked && {
              removeBlocked: element.removeBlocked,
            }),
          })),
        }
      }

      function editElement(input: unknown) {
        const request = parsed(elementInput, input)
        if (!request.ok) {
          return request
        }
        const { elementId, module: requested, ...fields } = request.data
        let module = requested
        let at: { line?: number; column?: number; expected_tag?: string } =
          fields
        if (elementId !== undefined) {
          if (invalidatedIds.has(elementId)) {
            return failure(
              "STALE_ELEMENT",
              `Element ${elementId} changed or was removed. Call listElements() for current IDs.`
            )
          }
          const found = [...inspections].find(
            ([key, inspection]) =>
              (requested === undefined || key === requested) &&
              inspection.handles.has(elementId)
          )
          if (!found) {
            return failure(
              "ELEMENT_NOT_FOUND",
              `No tracked element ${elementId}. Call listElements() for current IDs.`
            )
          }
          const element = found[1].handles.get(elementId)!
          module = found[0]
          at = {
            line: element.line,
            column: element.column,
            expected_tag: fields.expected_tag ?? element.name,
          }
        }
        const { line, column, expected_tag } = at
        if (line === undefined || expected_tag === undefined) {
          return failure(
            "INVALID_TOOL_INPUT",
            "Pass elementId, or line with expected_tag."
          )
        }
        const text = file(module)
        if (text === undefined) {
          return unknownModule()
        }
        const { action, prop, value, tag, jsx } = fields
        const edit = parseElementEdit({
          line,
          column,
          expected_tag,
          action,
          prop,
          value,
          text: fields.text,
          tag,
          jsx,
        })
        if (!edit.ok) {
          return failure(edit.code, edit.message)
        }
        const inspection = inspect(module, text)
        const applied = applyElementEdit(text, edit.edit, inspection.elements)
        if (!applied.ok) {
          return failure(applied.code, applied.message)
        }
        const next = applied.edit.source
        if (next === text) {
          return failure(
            "EDIT_NOOP",
            "The JSX edit leaves the source unchanged."
          )
        }
        const rejected = setFile(module, next)
        if (rejected) {
          return rejected
        }
        const handles = new Map<string, JsxElement>()
        for (const [id, element] of inspection.handles) {
          const moved = applied.edit.elementOf(element)
          if (moved) {
            handles.set(id, moved)
          } else {
            invalidatedIds.add(id)
          }
        }
        inspection.elements = applied.edit.elements
        inspection.handles = handles
        const { updated } = applied
        const resolvedId =
          elementId ??
          [...handles].find(([, element]) => element === updated)?.[0]
        return {
          ok: true as const,
          lineDelta: sourceLines(next).length - sourceLines(text).length,
          ...(updated && { line: updated.line, endLine: updated.endLine }),
          ...(resolvedId !== undefined && updated && { elementId: resolvedId }),
        }
      }

      function editView(input: unknown) {
        const request = parsed(viewToolSchemas.edit_view.inputSchema, input)
        if (!request.ok) {
          return request
        }
        const { module, old_string, new_string, replace_all } = request.data
        const text = file(module)
        if (text === undefined) {
          return unknownModule()
        }
        // The file may grow by what the rest of the draft leaves of the limit.
        const match = replaceSourceSpan(
          text,
          old_string,
          new_string,
          replace_all,
          draftLimit - utf8Bytes(draft) + utf8Length(text)
        )
        if (!match.ok) {
          return failure(match.code, match.message)
        }
        const rejected = setFile(module, match.source)
        if (rejected) {
          return rejected
        }
        invalidate(module)
        return { ok: true as const }
      }

      function writeModule(input: unknown) {
        const request = parsed(writeInput, input)
        if (!request.ok) {
          return request
        }
        const { module, source } = request.data
        if (
          module !== undefined &&
          ownModule(draft.modules, module) === undefined &&
          Object.keys(draft.modules ?? {}).length >= maxModules
        ) {
          return failure(
            "MODULE_LIMIT",
            `A draft can hold at most ${maxModules} modules.`
          )
        }
        const rejected = setFile(module, source)
        if (rejected) {
          return rejected
        }
        invalidate(module)
        return { ok: true as const }
      }

      function search(input: unknown) {
        const request = parsed(searchInput, input)
        if (!request.ok) {
          return request
        }
        const { query, module, caseSensitive } = request.data
        if (module !== undefined && file(module) === undefined) {
          return unknownModule()
        }
        const files =
          module === undefined
            ? [undefined, ...Object.keys(draft.modules ?? {})]
            : [module]
        // Offsets come from the original line: case folding can change lengths.
        const pattern = new RegExp(
          query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
          caseSensitive ? "g" : "gi"
        )
        const matches: {
          module?: string
          line: number
          column: number
          text: string
        }[] = []
        for (const name of files) {
          const lines = sourceLines(file(name)!)
          for (let index = 0; index < lines.length; index++) {
            const line = lines[index]!
            for (const found of line.matchAll(pattern)) {
              if (matches.length === maxSearchMatches) {
                return { ok: true as const, matches, truncated: true as const }
              }
              matches.push({
                ...(name !== undefined && { module: name }),
                line: index + 1,
                column: found.index + 1,
                text: line.length > 200 ? `${line.slice(0, 199)}…` : line,
              })
            }
          }
        }
        return { ok: true as const, matches }
      }

      function checkpoint(label: unknown) {
        const request = parsed(z.string().max(200).optional(), label)
        if (!request.ok) {
          return request
        }
        if (checkpoints.size >= checkpointLimit) {
          return failure(
            "CHECKPOINT_LIMIT",
            `A script can save at most ${checkpointLimit} checkpoints.`
          )
        }
        const id = `cp_${++nextCheckpoint}`
        checkpoints.set(id, clone(draft))
        return {
          ok: true as const,
          id,
          ...(request.data && { label: request.data }),
        }
      }

      function restore(id: unknown) {
        const saved = typeof id === "string" ? checkpoints.get(id) : undefined
        if (!saved) {
          return failure(
            "CHECKPOINT_NOT_FOUND",
            "Pass an ID returned by checkpoint()."
          )
        }
        const rejected = update(clone(saved))
        if (rejected) {
          return rejected
        }
        invalidateAll()
        return { ok: true as const }
      }

      // Stages a valid draft; the host publishes it after the script succeeds.
      async function commit() {
        const checked = await diagnose()
        if (!checked.ok) {
          return checked
        }
        if (checked.errors.length > 0) {
          return { ok: false as const, error: checked.errors[0]! }
        }
        pendingCommit = clone(draft)
        return { ok: true as const, budget: checked.budget }
      }

      function elementName(id: string) {
        for (const inspection of inspections.values()) {
          const element = inspection.handles.get(id)
          if (element) {
            return element.name
          }
        }
        return undefined
      }

      // The draft element that opens at a span, inspected on first use. A
      // module that does not parse has no elements.
      function elementAt({ module, line, column }: SourceSpan) {
        const text = file(module)
        if (text === undefined) {
          return undefined
        }
        let inspection: Inspection
        try {
          inspection = inspect(module, text)
        } catch {
          return undefined
        }
        const element = inspection.elements.find(
          (element) => element.line === line && element.column === column
        )
        return element && track(inspection, [element])[0]!
      }

      // Names a point's element by its source spelling, which can differ
      // from the rendered type for an aliased import.
      function tagged<T extends { readonly expectedTag?: string }>(
        point: T & { readonly elementId?: string } & SourceSpan
      ): T {
        const name =
          elementAt(point)?.element.name ??
          (point.elementId === undefined
            ? undefined
            : elementName(point.elementId))
        return name === undefined ? point : { ...point, expectedTag: name }
      }

      function located<T extends { readonly source?: SourceLocation }>(
        item: T
      ): T {
        const { source } = item
        if (!source) {
          return item
        }
        const { callSite } = source
        return {
          ...item,
          source: {
            ...tagged(source),
            ...(callSite && { callSite: tagged(callSite) }),
          },
        }
      }

      async function mountDraft(
        signal: AbortSignal | undefined,
        request: { viewport?: ViewportSize; state?: unknown }
      ) {
        const result = evaluate()
        if ("ok" in result) {
          return result
        }
        const { compiled } = result
        if (!compiled) {
          return { ok: false as const, error: result.error! }
        }
        if (!turn.session) {
          const session = await targetPreview!.createSession()
          if (turn.closed) {
            await session.dispose()
            return failure("TASK_ABORTED", "Task activation aborted.")
          }
          turn.session = session
        }
        const version = draftVersion
        const { viewport, state } = request
        if (viewport) {
          lastViewport = viewport
        }
        const reply = await turn.session.mount({
          view: compiled.view,
          data,
          ...(lastViewport && { viewport: lastViewport }),
          ...(state !== undefined && { state: state as Data }),
          ...(compiled.components && { components: compiled.components }),
          ...(compiled.styles !== undefined && { styles: compiled.styles }),
          // Spans resolve against the mounted draft only.
          resolveElementId: (span) =>
            draftVersion === version ? elementAt(span)?.id : undefined,
          signal,
        })
        mountedVersion = reply.ok ? version : undefined
        renderFailure = reply.ok ? failureOf(reply.errors) : undefined
        return plainData(reply)
      }

      async function mount(signal: AbortSignal | undefined, input: unknown) {
        const request = parsed(mountInput, input ?? {})
        return request.ok ? mountDraft(signal, request.data) : request
      }

      function failureOf(errors: readonly RenderErrorInfo[]) {
        return errors.length > 0
          ? { ok: false as const, error: plainData(errors[0]) }
          : undefined
      }

      // Mounts the current draft when the preview is missing or stale. A
      // view left in a render error has no session to inspect until a later
      // mount renders without errors.
      async function freshSession(signal: AbortSignal | undefined) {
        if (!turn.session || mountedVersion !== draftVersion) {
          const reply = (await mountDraft(signal, {})) as {
            ok: boolean
          }
          if (!reply.ok) {
            return reply
          }
        }
        return renderFailure ?? turn.session!
      }

      async function auditLayout(
        signal: AbortSignal | undefined,
        input: unknown
      ) {
        const request = parsed(auditInput, input ?? {})
        if (!request.ok) {
          return request
        }
        const session = await freshSession(signal)
        if ("ok" in session) {
          return session
        }
        const reply = await session.auditLayout({ ...request.data, signal })
        return plainData({ ...reply, issues: reply.issues.map(located) })
      }

      async function interact(signal: AbortSignal | undefined, input: unknown) {
        const request = parsed(interactInput, input)
        if (!request.ok) {
          return request
        }
        const session = await freshSession(signal)
        if ("ok" in session) {
          return session
        }
        const reply = await session.interact(
          request.data as InteractAction,
          signal
        )
        renderFailure = failureOf(reply.errors)
        return plainData(reply)
      }

      async function query(
        signal: AbortSignal | undefined,
        target: unknown,
        input: unknown
      ) {
        const request = parsed(queryInput, input ?? {})
        if (!request.ok) {
          return request
        }
        const chosen = parsed(selector, target)
        if (!chosen.ok) {
          return chosen
        }
        const session = await freshSession(signal)
        if ("ok" in session) {
          return session
        }
        const reply = await session.query(chosen.data, request.data)
        return plainData(
          reply.ok ? { ...reply, matches: reply.matches.map(located) } : reply
        )
      }

      async function capture(signal: AbortSignal | undefined, input: unknown) {
        const request = parsed(captureInput, input ?? {})
        if (!request.ok) {
          return request
        }
        if (captures.length >= captureBounds.maxCaptures) {
          return failure(
            "CAPTURE_LIMIT",
            `A script can capture at most ${captureBounds.maxCaptures} images.`
          )
        }
        const session = await freshSession(signal)
        if ("ok" in session) {
          return session
        }
        const reply = await session.capture({ ...request.data, signal })
        if (!reply.ok) {
          return plainData(reply)
        }
        const remaining = captureBounds.maxCaptureBytes - captureBytes
        const data = isRecord(reply.image) ? reply.image.data : undefined
        if (typeof data === "string" && data.length > remaining) {
          return failure(
            "CAPTURE_TOO_LARGE",
            `Captures in one script can total at most ${captureBounds.maxCaptureBytes} base64 bytes. Capture fewer, smaller or lower-quality images.`
          )
        }
        const pixels = imageOf(reply.image, remaining)
        if (!pixels) {
          return failure(
            "CAPTURE_INVALID",
            "The preview returned no valid image."
          )
        }
        captureBytes += pixels.data.length
        const label = request.data.label ?? reply.image.label
        const { width, height, skippedAssets } = pixels
        // The script names every capture; adapter IDs could collide.
        const id = `cap_${captures.length + 1}`
        captures.push({ id, ...(label && { label }), ...pixels })
        return {
          ok: true as const,
          captureId: id,
          ...(label && { label }),
          width,
          height,
          ...(skippedAssets !== undefined && { skippedAssets }),
        }
      }

      // Effects report failures as data and never throw into the guest.
      async function guarded(run: () => unknown) {
        try {
          return (await run()) as Data
        } catch (error) {
          return { ok: false, error: renderError(error) }
        }
      }

      function effect(run: (...args: unknown[]) => unknown): Effect {
        return (_context, ...args) => guarded(() => run(...args))
      }

      // Preview effects receive the task's abort signal.
      function previewEffect(
        run: (signal: AbortSignal | undefined, ...args: unknown[]) => unknown
      ): Effect {
        return (context, ...args) =>
          guarded(() =>
            run(
              (context.signal as AbortSignal | undefined) ?? runSignal,
              ...args
            )
          )
      }

      const effects: Record<string, Record<string, Effect>> = {
        "ts0:view": {
          read: effect((input) => {
            const request = parsed(
              viewToolSchemas.read_view.inputSchema,
              input ?? {}
            )
            return request.ok
              ? readFiles(draft, request.data, () => {
                  const result = evaluate()
                  if ("ok" in result || !result.budget) {
                    throw new Error("The draft has no render budget.")
                  }
                  return result.budget
                })
              : request
          }),
          listComponents: effect(() => componentList(catalog, componentNotes)),
          getSnippet: effect((name) =>
            typeof name === "string" && snippetTexts.has(name)
              ? { ok: true, text: snippetTexts.get(name) }
              : failure(
                  "SNIPPET_NOT_FOUND",
                  `No snippet named ${JSON.stringify(name)}. Available snippets: ${[...snippetTexts.keys()].join(", ") || "none"}.`
                )
          ),
          listElements: effect(listElements),
          editElement: effect(editElement),
          editView: effect(editView),
          writeModule: effect(writeModule),
          search: effect(search),
          diagnostics: effect(diagnose),
          checkpoint: effect(checkpoint),
          restore: effect(restore),
          commit: effect(commit),
        },
        ...(targetPreview && {
          "ts0:preview": {
            mount: previewEffect(mount),
            auditLayout: previewEffect(auditLayout),
            interact: previewEffect(interact),
            query: previewEffect(query),
            capture: previewEffect(capture),
          },
        }),
      }
      const task = compileAsync(source, { effects, limits })
      const { value, metrics } = await task.callWithMetrics(
        entryExport(task.exports, exportName),
        callArgs(args),
        { signal: runSignal }
      )
      const result = runResult(value, metrics, maxBytes)
      if (!result.ok) {
        return attach({ ...result, committed: false as const })
      }
      if (deadline !== undefined && monotonicNow() >= deadline) {
        timedOut = true
      }
      if (timedOut || runSignal.aborted) {
        return attach(aborted())
      }
      if (!pendingCommit) {
        return attach({ ...result, committed: false })
      }
      // The terminal host step: publish the staged draft once.
      const refused = commitFailure(
        await target.commit(baseRevision, pendingCommit, { signal: runSignal })
      )
      if (refused) {
        if (deadline !== undefined && monotonicNow() >= deadline) {
          timedOut = true
        }
        return attach(
          timedOut || runSignal.aborted
            ? aborted()
            : scriptFailure(refused.code, refused.message)
        )
      }
      return attach({ ...result, committed: true })
    } catch (error) {
      return attach(
        runSignal.aborted
          ? aborted()
          : { ...runError(error), committed: false as const }
      )
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener("abort", stop)
      turn.closed = true
      // Disposal never delays or replaces the script result.
      try {
        void Promise.resolve(turn.session?.dispose()).catch(() => {})
      } catch {
        // A synchronous disposal failure is ignored too.
      }
    }
  }

  const description = `Run a bounded async TypeScript script that edits a draft of the active ts0 view through "ts0:view" effects${hasPreview ? ' and checks it in a live preview through "ts0:preview" effects' : ""}. The view changes only when the script calls commit() and then returns successfully. Pass reusable JSX through snippets and read it with getSnippet(name).`
  const catalogLine = `Call listComponents() for the catalog. Its guest import module is ${JSON.stringify(catalog.module)}.`
  const instructions = [
    ...scriptInstructions(toolName, hasPreview),
    catalogLine,
    guestReference,
  ].join("\n\n")
  const tools: ToolSet = {
    [toolName]: {
      description,
      inputSchema: scriptInput,
      toModelOutput: ({ output }: { output: unknown }) =>
        viewScriptToModelOutput(output, {
          ...captureBounds,
          maxResultBytes: maxBytes,
        }),
      ...(document && {
        execute: (
          input: unknown,
          execution?: { readonly abortSignal?: AbortSignal }
        ) =>
          execute(toolName, input, document, preview, execution?.abortSignal),
      }),
    },
  }
  return { tools, execute, instructions }
}

/**
 * The direct view tools and `run_view_script` behind one `tools`, `execute`
 * and `instructions`.
 */
function createTs0ViewAuthoringTools({
  toolNames,
  scriptToolName = "run_view_script",
  ...options
}: Ts0ViewAuthoringToolsOptions) {
  const direct = createTs0ViewTools({ ...options, toolNames })
  if (Object.hasOwn(direct.tools, scriptToolName)) {
    throw new TypeError("View tool names must be distinct and nonempty.")
  }
  const script = createTs0ViewScriptTools({
    ...options,
    toolName: scriptToolName,
  })
  const name = (key: keyof typeof viewToolSchemas) => toolNames?.[key] ?? key
  const hasPreview = options.hasPreview ?? options.preview !== undefined

  function execute(
    tool: string,
    input: unknown,
    target: ViewDocument | undefined = options.document,
    targetPreview: PreviewAdapter | undefined = options.preview,
    signal?: AbortSignal
  ) {
    return tool === scriptToolName
      ? script.execute(tool, input, target, targetPreview, signal)
      : direct.execute(tool, input, target, signal)
  }

  const instructions = [
    `Use ${name("write_view")} to generate a whole view or rewrite it, and ${name("edit_element")} or ${name("edit_view")} for one selected element or one exact span. Use ${scriptToolName} for multi-element refactors, ${hasPreview ? "layout audits with fix loops, viewport and interaction checks, screenshots, " : ""}and any change that needs several dependent steps.`,
    direct.instructions,
    ...scriptInstructions(scriptToolName, hasPreview),
  ].join("\n\n")
  return {
    tools: { ...direct.tools, ...script.tools } as ToolSet,
    execute,
    instructions,
  }
}

export {
  admitCapturedImages,
  createTs0ViewAuthoringTools,
  createTs0ViewScriptTools,
  viewScriptToModelOutput,
}
export type {
  CaptureLimits,
  CapturedImage,
  CompiledDraftView,
  ImageMediaType,
  InteractAction,
  LayoutIssue,
  LayoutIssueKind,
  ModelOutputLimits,
  PreviewAdapter,
  PreviewFailure,
  PreviewSession,
  QueryMatch,
  Rect,
  SourceLocation,
  Ts0ViewAuthoringToolsOptions,
  Ts0ViewScriptToolsOptions,
  ViewFiles,
  ViewportSize,
  ViewRefusal,
  ViewScriptFailure,
  ViewScriptInput,
  ViewScriptOutput,
  ViewScriptSuccess,
  ViewStyles,
}
