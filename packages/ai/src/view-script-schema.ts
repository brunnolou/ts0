import type { JSONValue, Tool } from "ai"
import { z } from "zod"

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

/** A script's budget, as `TaskMetrics` from `@ts0/core/async` reports it. */
type ScriptMetrics = {
  readonly fuelUsed: number
  readonly peakMemory: number
  readonly committedEffects: number
}

type ScriptError = {
  readonly code: string
  readonly message: string
  readonly line: number
  readonly column: number
  readonly module?: string
}

type ViewportSize = {
  readonly width: number
  readonly height: number
}

type ViewScriptSchemaOptions = ModelOutputLimits & {
  /** The catalog's guest import module, `catalog.module`. */
  readonly module: string
  /** Defaults to `run_view_script`. */
  readonly toolName?: string
  /** Describes the `"ts0:preview"` effects. Defaults to false. */
  readonly hasPreview?: boolean
  /**
   * The viewports the instructions name for a committed script's layout
   * audit. Defaults to one 1280×800 viewport.
   */
  readonly viewports?: readonly ViewportSize[]
}

const defaultViewports: readonly ViewportSize[] = [{ width: 1280, height: 800 }]

function viewportSize(value: unknown): value is ViewportSize {
  return (
    isRecord(value) &&
    [value.width, value.height].every(
      (side) =>
        Number.isInteger(side) && 0 < Number(side) && Number(side) <= 10_000
    )
  )
}

type ToolResultOutput = Awaited<
  ReturnType<NonNullable<Tool<unknown, unknown>["toModelOutput"]>>
>

const runInput = z.strictObject({
  source: z.string(),
  exportName: z.string().min(1).optional(),
  args: z.array(z.unknown()).optional(),
})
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

function count(name: string, value: number | undefined, fallback: number) {
  const limit = value ?? fallback
  if (!Number.isSafeInteger(limit) || limit < 0) {
    throw new RangeError(`${name} must be a nonnegative safe integer.`)
  }
  return limit
}

function resultLimit(limit = 64 * 1024) {
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new RangeError("maxResultBytes must be a positive safe integer.")
  }
  return limit
}

// UTF-8 length of text without encoding it. Lone surrogates count 3.
function utf8Length(text: string) {
  let bytes = 0
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index)
    if (code < 0x80) {
      bytes += 1
    } else if (code < 0x800) {
      bytes += 2
    } else if (
      code >= 0xd800 &&
      code <= 0xdbff &&
      (text.charCodeAt(index + 1) & 0xfc00) === 0xdc00
    ) {
      bytes += 4
      index++
    } else {
      bytes += 3
    }
  }
  return bytes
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

function taskMetrics(value: unknown): ScriptMetrics | undefined {
  if (!isRecord(value)) {
    return undefined
  }
  const { fuelUsed, peakMemory, committedEffects } = value
  return [fuelUsed, peakMemory, committedEffects].every(
    (metric) => Number.isSafeInteger(metric) && Number(metric) >= 0
  )
    ? ({ fuelUsed, peakMemory, committedEffects } as ScriptMetrics)
    : undefined
}

function scriptError(value: unknown): ScriptError | undefined {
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
            readonly budget: ScriptMetrics
            readonly layout?: JSONValue
          }
        | {
            readonly ok: true
            readonly committed: boolean
            readonly value: JSONValue
            readonly budget: ScriptMetrics
            readonly layout?: JSONValue
          }
        | {
            readonly ok: false
            readonly committed: false
            readonly error: ScriptError
          }
    }
  | { readonly ok: false; readonly reason: "invalid" }
  | {
      readonly ok: false
      readonly reason: "too-large"
      readonly committed: boolean
    }

// Each entry's viewport with its issues, or with the error that stopped its
// audit. Issue fields pass as plain JSON.
function layoutOf(value: unknown) {
  if (!Array.isArray(value)) {
    return undefined
  }
  const entries: Record<string, unknown>[] = []
  for (const entry of value) {
    if (!isRecord(entry) || !viewportSize(entry.viewport)) {
      return undefined
    }
    const { width, height } = entry.viewport
    const viewport = { width, height }
    const { error, issues, truncated } = entry
    if (error !== undefined) {
      const { code, message } = isRecord(error) ? error : {}
      if (
        typeof code !== "string" ||
        typeof message !== "string" ||
        issues !== undefined ||
        truncated !== undefined
      ) {
        return undefined
      }
      entries.push({ viewport, error: { code, message } })
    } else if (
      Array.isArray(issues) &&
      issues.every(isRecord) &&
      (truncated === undefined || truncated === true)
    ) {
      entries.push({ viewport, issues, ...(truncated && { truncated }) })
    } else {
      return undefined
    }
  }
  return entries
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
    // Only a published view has a layout audit.
    let extra: { layout?: JSONValue } = {}
    if (output.layout !== undefined) {
      const layout = committed ? layoutOf(output.layout) : undefined
      const bounded = layout ? boundedJsonValue(layout, maxBytes) : undefined
      if (!bounded?.ok) {
        return bounded?.reason === "too-large"
          ? { ok: false, reason: "too-large", committed }
          : { ok: false, reason: "invalid" }
      }
      extra = { layout: bounded.value }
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
        ...extra,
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
      JSON.stringify({ ok: true, value: null, budget, ...extra })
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
      summary: { ok, committed, value: bounded.value, budget, ...extra },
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

function scriptInstructions(
  toolName: string,
  hasPreview: boolean,
  viewports: readonly ViewportSize[]
) {
  const viewApi = [
    "read(input?)",
    "listComponents({ prefix? })",
    "listElements({ module?, tag? })",
    "editElement({ elementId | line, column?, expected_tag?, module?, action, ... })",
    "editView({ edits: [{ old_string, new_string, replace_all? }, ...], module? })",
    "writeModule({ module?, source })",
    "search({ query, module?, caseSensitive? })",
    "diagnostics()",
    "checkpoint(label?)",
    "restore(checkpoint)",
    "commit()",
  ]
  const previewApi = [
    "mount({ viewport?, state? })",
    "auditLayout({ maxIssues? })",
    "interact({ click, text? } | { type, value, clear? } | { scroll, top?, left? } | { key, target? } | { dispatch: action })",
    "query(selector, { limit? })",
    "capture({ target?, label?, dpr?, format?, quality? })",
  ]
  return [
    `Use ${toolName} to run one bounded script over a draft of the view. Write \`export async function run(snippets) { ... }\` or \`export const run = async (snippets) => { ... }\`. Import effects with named imports at the top of the file. In the task body, await each effect as a whole statement, initializer, assignment or return value, such as \`const r = await effect(...)\`, never inside callbacks, helpers or larger expressions. There is no try/catch and no Array.push; build arrays with spread. Each effect returns { ok: true, ... } or { ok: false, error: { code, message } }; check r.ok before continuing. Pass multi-line JSX through the snippets input; the host calls run(snippets), so read each one as snippets.name, a string. For example:\n\n\`\`\`ts\nimport { editView, commit } from "ts0:view"\nexport async function run(snippets) {\n  const r = await editView({ edits: [{ old_string: "</main>", new_string: snippets.row + "</main>" }] })\n  if (!r.ok) { return r }\n  return await commit()\n}\n\`\`\``,
    `Import from "ts0:view": ${viewApi.join(", ")}. Edits change only the draft. diagnostics() reports errors in the draft view; a script error, such as a syntax error or an exhausted budget, fails the whole run instead. commit() checks the draft and stages it. The host publishes the staged draft once, after the script returns successfully; the result's committed field says whether the view changed. editView applies its edits in order and changes the draft only when every edit applies. Use elementId values from listElements() for successive edits; an editView, writeModule or restore call invalidates them for the edited file.`,
    hasPreview &&
      `Import from "ts0:preview": ${previewApi.join(", ")}. A committed script returns layout, the layout audit of the saved view at ${viewports.map(({ width, height }) => `${width}×${height}`).join(" and ")}, so a script needs no mount() or auditLayout() unless it tests interaction or state. Preview effects mount the current draft first whenever it changed; call mount() only to set a viewport or a starting state. auditLayout() returns ok: true even when it finds issues. query() returns an instanceId for each match; pass it as the click, type, scroll, key or capture target when a selector matches several elements. capture() is optional, for checking what the audit cannot measure, such as content: capture() shows the whole view at its full height, capture({ target }) one element, and captures return to you as images beside the script result. A failed capture must never stop a commit: call commit() whether or not capture() succeeds.`,
  ].filter((line): line is string => typeof line === "string")
}

/**
 * The `run_view_script` definition without its execution: what a server needs
 * to offer the tool and turn its results into model output. It imports only
 * `zod` at run time, so it loads in plain Node without the catalog.
 */
function viewScriptSchema({
  module,
  toolName = "run_view_script",
  hasPreview = false,
  viewports,
  ...limits
}: ViewScriptSchemaOptions) {
  if (!toolName) {
    throw new TypeError("The view script tool name must be nonempty.")
  }
  const sizes = viewports ?? defaultViewports
  if (sizes.length === 0 || !sizes.every(viewportSize)) {
    throw new TypeError(
      "View script viewports must be one or more integer sizes from 1 to 10000."
    )
  }
  const outputLimits = {
    ...captureLimits(limits),
    maxResultBytes: resultLimit(limits.maxResultBytes),
  }
  const tool = {
    description: `Run a bounded async TypeScript script that edits a draft of the active ts0 view through "ts0:view" effects${hasPreview ? ' and checks it in a live preview through "ts0:preview" effects' : ""}. The view changes only when the script calls commit() and then returns successfully. Pass reusable JSX through snippets; the script receives them as run(snippets).`,
    inputSchema: runInput.omit({ args: true }).extend({
      snippets: z.record(z.string(), z.string().max(100_000)).optional(),
    }),
    toModelOutput: ({ output }: { output: unknown }) =>
      viewScriptToModelOutput(output, outputLimits),
  }
  const instructions = [
    ...scriptInstructions(toolName, hasPreview, sizes),
    `In a script, listComponents() returns every catalog component; listComponents({ prefix }) returns those whose names start with the case-sensitive prefix. Its guest import module is ${JSON.stringify(module)}.`,
  ].join("\n\n")
  const tools: Record<string, typeof tool> = { [toolName]: tool }
  return { tools, instructions }
}

export {
  admitCapturedImages,
  captureLimits,
  count,
  imageOf,
  isRecord,
  resultLimit,
  runInput,
  utf8Length,
  viewScriptSchema,
  viewScriptToModelOutput,
}
export type {
  CaptureLimits,
  CapturedImage,
  ImageMediaType,
  ModelOutputLimits,
  ScriptError,
  ScriptMetrics,
  ViewScriptSchemaOptions,
  ViewportSize,
}
