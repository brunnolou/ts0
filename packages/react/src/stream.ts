import type { Arg } from "@ts0/core"
import {
  compileView,
  evaluateSlot,
  evaluateUntilSettled,
  formatRenderError,
  pendingExport,
  renderView,
  tsxPrefixLength,
} from "./compile-view.js"
import {
  SLOT_ID,
  TsxSectionError,
  validateSlotIds,
  withAbort,
  type AcceptedSlot,
  type Catalog,
  type CatalogConfig,
  type CompiledTsxView,
  type ParseTsxSectionsOptions,
  type RenderErrorInfo,
  type SectionEvent,
  type StreamTsxOptions,
  type StreamTsxViewOptions,
  type TsxChunkSource,
  type TsxSection,
  type ViewStreamEvent,
} from "./types.js"

type Frame = {
  readonly id: string
  readonly line: number
  readonly parts: string[]
  bytes: number
}
type LocatedSection = TsxSection & { readonly headerLine: number }

const HEADER = /^[ \t]*```[ \t]*(?:tsx|jsx)/i
const CLOSE = /^[ \t]*```[ \t]*$/
const DEFAULT_SECTION_BYTES = 65_536
const invalidChunk = Symbol()
const streamFailure: RenderErrorInfo = Object.freeze({
  code: "STREAM_ERROR",
  category: "stream",
  message: "Could not read the TSX stream.",
})

// The prefix and tail have disjoint jobs: no whitespace can be repartitioned
// between adjacent quantifiers when a line terminator rejects the tail.
function sectionHeader(marker: string): string | undefined {
  const prefix = HEADER.exec(marker)
  if (prefix === null) {
    return undefined
  }
  const tail = marker.slice(prefix[0].length)
  if (tail !== "" && tail[0] !== " " && tail[0] !== "\t") {
    return undefined
  }
  if (/[\r\n\u2028\u2029]/.test(tail)) {
    return undefined
  }
  return tail.trim()
}

function invalidChunkError(): TsxSectionError {
  return new TsxSectionError("INVALID_CHUNK", "", "Expected a string chunk.")
}

function sectionByteLimit(maxBytes = DEFAULT_SECTION_BYTES): number {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) {
    throw new TsxSectionError(
      "INVALID_SECTION_LIMIT",
      "",
      "maxSectionBytes must be a positive integer."
    )
  }
  return maxBytes
}

// Read string chunks until the producer ends, fails, or the caller aborts.
async function* chunksOf(source: TsxChunkSource, signal?: AbortSignal) {
  if (signal?.aborted) {
    return
  }
  const controller =
    typeof source === "function" && signal === undefined
      ? new AbortController()
      : undefined
  const activeSignal = signal ?? controller?.signal
  const chunks = typeof source === "function" ? source(activeSignal!) : source
  const asyncIterator = (chunks as Partial<AsyncIterable<string>>)[
    Symbol.asyncIterator
  ]
  const iterator =
    asyncIterator == null
      ? (chunks as Iterable<string>)[Symbol.iterator]()
      : asyncIterator.call(chunks)
  let done = false
  try {
    while (!activeSignal?.aborted) {
      const next = await withAbort(activeSignal, () => iterator.next())
      if (next.done) {
        done = true
        break
      }
      const chunk = next.value
      if (typeof chunk !== "string") {
        throw invalidChunk
      }
      yield chunk
    }
  } catch (error) {
    if (!activeSignal?.aborted) {
      throw error
    }
  } finally {
    if (!done) {
      controller?.abort()
      try {
        // An async generator may queue return() behind a pending next().
        void Promise.resolve(iterator.return?.()).catch(() => undefined)
      } catch {
        // A cleanup failure must not mask a producer or framing failure.
      }
    }
  }
}

// Bound a pending line even when a chunk has no line breaks. Retain the line
// ending for source fidelity and byte accounting.
async function* lines(
  source: TsxChunkSource,
  limit: number,
  signal?: AbortSignal
) {
  let parts: string[] = []
  let size = 0
  let fenceWidth = 0
  let fencePrefix = true
  let fenceHasInfo = false
  for await (const chunk of chunksOf(source, signal)) {
    let start = 0
    while (start < chunk.length && !signal?.aborted) {
      const newline = chunk.indexOf("\n", start)
      const end = newline === -1 ? chunk.length : newline + 1
      let suffix = start
      // Track the delimiter even after the bounded line buffer fills.
      if (fencePrefix) {
        const prefix = fenceWidth === 0 ? /^[ \t]*(`*)/ : /^(`*)/
        const match = prefix.exec(chunk.slice(start, end))!
        fenceWidth += match[1].length
        suffix += match[0].length
        fencePrefix = suffix === end
      }
      if (fenceWidth >= 4 && !fenceHasInfo && !fencePrefix) {
        fenceHasInfo = /\S/.test(chunk.slice(suffix, end))
      }
      if (size < limit) {
        parts.push(chunk.slice(start, Math.min(end, start + limit - size)))
      }
      size += end - start
      if (newline !== -1) {
        yield {
          text: parts.join(""),
          overflow: size > limit,
          fenceWidth,
          fenceHasInfo,
        }
        parts = []
        size = 0
        fenceWidth = 0
        fencePrefix = true
        fenceHasInfo = false
      }
      start = end
    }
  }
  if (!signal?.aborted && size > 0) {
    yield {
      text: parts.join(""),
      overflow: size > limit,
      fenceWidth,
      fenceHasInfo,
    }
  }
}

async function* readSections(
  chunks: TsxChunkSource,
  allowed: ReadonlySet<string> | undefined,
  maxBytes: number,
  signal?: AbortSignal,
  missing = new Set<string>()
): AsyncGenerator<LocatedSection | TsxSectionError> {
  let current: Frame | undefined
  let proseFence = 0
  let line = 0
  const encoder = new TextEncoder()
  const unclosed = (frame: Frame): TsxSectionError =>
    new TsxSectionError(
      "UNCLOSED_SECTION",
      frame.id,
      `TSX section "${frame.id}" is unclosed.`,
      { line: frame.line, column: 1 }
    )

  for await (const { text, overflow, fenceWidth, fenceHasInfo } of lines(
    chunks,
    Math.max(maxBytes, 1024) + 2,
    signal
  )) {
    if (signal?.aborted) {
      return
    }
    line += 1
    const marker = text.replace(/\r?\n$/, "")
    if (proseFence > 0) {
      if (fenceWidth >= proseFence && !fenceHasInfo) {
        proseFence = 0
      }
      continue
    }
    if (current === undefined && fenceWidth >= 4) {
      proseFence = fenceWidth
      continue
    }
    const header = overflow ? undefined : sectionHeader(marker)
    if (header !== undefined) {
      if (current !== undefined) {
        yield unclosed(current)
        current = undefined
      }
      const id = header
      if (!SLOT_ID.test(id)) {
        yield new TsxSectionError(
          "MALFORMED_SECTION",
          "",
          "A TSX fence requires a valid slot ID.",
          { line, column: 1 }
        )
      } else if (allowed && !allowed.has(id)) {
        yield new TsxSectionError(
          "UNKNOWN_SLOT",
          id,
          `TSX slot "${id}" is not allowed.`,
          { line, column: 1 }
        )
      } else {
        missing.delete(id)
        current = { id, line, parts: [], bytes: 0 }
      }
    } else if (!overflow && CLOSE.test(marker)) {
      if (current !== undefined) {
        yield {
          id: current.id,
          source: current.parts.join(""),
          headerLine: current.line,
        }
        current = undefined
      }
    } else if (current !== undefined) {
      current.bytes += overflow ? maxBytes + 1 : encoder.encode(text).byteLength
      if (current.bytes > maxBytes) {
        yield new TsxSectionError(
          "SECTION_LIMIT",
          current.id,
          `TSX section "${current.id}" exceeds ${maxBytes} bytes.`,
          { line, column: 1 }
        )
        current = undefined
      } else {
        current.parts.push(text)
      }
    }
  }
  if (signal?.aborted) {
    return
  }
  if (current !== undefined) {
    yield unclosed(current)
  }
  for (const id of missing) {
    if (signal?.aborted) {
      return
    }
    yield new TsxSectionError(
      "MISSING_SLOT",
      id,
      `No TSX section was received for slot "${id}".`
    )
  }
}

async function* parseTsxSections(
  chunks: TsxChunkSource,
  options: ParseTsxSectionsOptions = {}
): AsyncGenerator<TsxSection> {
  const allowed =
    options.allowedSlots === undefined
      ? undefined
      : validateSlotIds(options.allowedSlots)
  try {
    for await (const section of readSections(
      chunks,
      allowed,
      sectionByteLimit(options.maxSectionBytes),
      options.signal
    )) {
      if (section instanceof TsxSectionError) {
        throw section
      }
      yield { id: section.id, source: section.source }
    }
  } catch (error) {
    throw error === invalidChunk ? invalidChunkError() : error
  }
}

function formatStreamError(error: unknown): RenderErrorInfo {
  return error === invalidChunk
    ? formatRenderError(invalidChunkError())
    : streamFailure
}

type EvaluatedSection<T, Failure = RenderErrorInfo> =
  | { readonly id: string; readonly value: T }
  | {
      readonly id: string
      readonly error: Failure
      readonly headerLine?: number
    }

type StreamUpdate<T> =
  | {
      type: "read"
      result: IteratorResult<LocatedSection | TsxSectionError, void>
    }
  | { type: "producer-error"; error: unknown }
  | { type: "evaluated"; result: EvaluatedSection<T, unknown> }

async function* evaluateSections<T>(
  chunks: TsxChunkSource,
  allowed: ReadonlySet<string>,
  maxBytes: number,
  missing: Set<string>,
  signal: AbortSignal | undefined,
  evaluate: (section: TsxSection, signal: AbortSignal) => T | Promise<T>
): AsyncGenerator<EvaluatedSection<T>> {
  const controller = new AbortController()
  const sections = readSections(
    chunks,
    allowed,
    maxBytes,
    controller.signal,
    missing
  )
  const pending = new Map<string, AbortController>()
  const updates: StreamUpdate<T>[] = []
  let wake: (() => void) | undefined
  let producer: "idle" | "reading" | "done" = "idle"

  function enqueue(update: StreamUpdate<T>) {
    updates.push(update)
    wake?.()
  }

  function cancelPending() {
    for (const revision of pending.values()) {
      revision.abort()
    }
    pending.clear()
  }

  function abort() {
    controller.abort(signal?.reason)
    cancelPending()
    wake?.()
  }

  function start(section: LocatedSection) {
    const { id } = section
    const revision = new AbortController()
    pending.set(id, revision)
    const finish = (result: EvaluatedSection<T, unknown>) => {
      if (!revision.signal.aborted) {
        pending.delete(id)
        enqueue({ type: "evaluated", result })
      }
    }
    const fail = (error: unknown) =>
      finish({ id, error, headerLine: section.headerLine })
    try {
      const output = evaluate(section, revision.signal)
      if (output instanceof Promise) {
        void output.then((value) => finish({ id, value }), fail)
      } else {
        finish({ id, value: output })
      }
    } catch (error) {
      fail(error)
    }
  }

  function receive(
    result: IteratorResult<LocatedSection | TsxSectionError, void>
  ) {
    if (!result.done) {
      const { id } = result.value
      pending.get(id)?.abort()
      pending.delete(id)
    }
    enqueue({ type: "read", result })
  }

  function producerFailed(error: unknown) {
    cancelPending()
    enqueue({ type: "producer-error", error })
  }

  if (signal?.aborted) {
    return
  }
  signal?.addEventListener("abort", abort, { once: true })
  try {
    while (!controller.signal.aborted) {
      const update = updates.shift()
      if (update?.type === "evaluated") {
        const { result } = update
        yield "error" in result
          ? { ...result, error: formatRenderError(result.error) }
          : result
      } else if (update?.type === "producer-error") {
        throw update.error
      } else if (update?.type === "read") {
        producer = update.result.done ? "done" : "idle"
        if (!update.result.done) {
          const section = update.result.value
          if (section instanceof TsxSectionError) {
            yield { id: section.id, error: formatRenderError(section) }
          } else {
            start(section)
          }
        }
      } else if (producer === "done" && pending.size === 0) {
        return
      } else {
        if (producer === "idle") {
          producer = "reading"
          void sections.next().then(receive, producerFailed)
        }
        // A single outstanding read and a single wakeup keep the buffer bounded.
        await new Promise<void>((resolve) => {
          wake = resolve
        })
        wake = undefined
      }
    }
  } catch (error) {
    cancelPending()
    if (!controller.signal.aborted) {
      yield { id: "", error: formatStreamError(error) }
    }
  } finally {
    signal?.removeEventListener("abort", abort)
    if (producer !== "done") {
      controller.abort(signal?.reason)
    }
    cancelPending()
    await sections.return(undefined)
  }
}

async function* streamTsxSections<C extends CatalogConfig>(
  chunks: TsxChunkSource,
  options: StreamTsxOptions<C>
): AsyncGenerator<SectionEvent<C>> {
  const allowed = validateSlotIds(options.slots)
  const maxBytes = sectionByteLimit(options.maxSectionBytes)
  const slots = Object.freeze([...allowed])
  yield { type: "layout", slots }
  const { signal } = options
  const accepted = new Map<
    string,
    { source: string; data: Arg; output: AcceptedSlot<C> }
  >()

  function evaluate({ id, source }: TsxSection, signal: AbortSignal) {
    const { data } = options
    const previous = accepted.get(id)
    if (previous?.source === source && Object.is(previous.data, data)) {
      return previous
    }
    const output = evaluateSlot(id, source, options, data, signal)
    return output instanceof Promise
      ? output.then((value) => ({ source, data, output: value }))
      : { source, data, output }
  }

  for await (const result of evaluateSections(
    chunks,
    allowed,
    maxBytes,
    new Set(allowed),
    signal,
    evaluate
  )) {
    if (signal?.aborted) {
      return
    }
    const { id } = result
    if ("error" in result) {
      const { error, headerLine } = result
      const span = error.span
      const documentSpan =
        span && span.module === undefined
          ? { line: span.line + (headerLine ?? 0), column: span.column }
          : undefined
      yield {
        type: "section-error",
        id,
        error,
        ...(documentSpan && { documentSpan }),
      }
    } else {
      accepted.set(id, result.value)
      yield { type: "section", id, ...result.value.output }
    }
  }
}

// Core's default `maxSourceLength`. A frame cannot compile a longer source.
const DEFAULT_SOURCE_LENGTH = 65_536
// Measure at least half the previous prefix length further into the source
// each time. The measured prefixes and frame inputs each total at most three
// times the source length.
const FRAME_INTERVAL = 64

type Settled<T> = { readonly value: T } | { readonly error: unknown }

async function settle<T>(
  signal: AbortSignal | undefined,
  run: () => T | Promise<T>
): Promise<Settled<T>> {
  try {
    return { value: await withAbort(signal, run) }
  } catch (error) {
    return { error }
  }
}

// The element type a frame draws for an unresolved component tag.
function pendingType(catalog: Catalog, pending?: string): string | undefined {
  if (pending === undefined) {
    return undefined
  }
  const type = Object.getOwnPropertyDescriptor(catalog.imports, pending)?.value
  if (typeof type !== "string") {
    throw new TsxSectionError(
      "INVALID_PENDING",
      "",
      "pending must name a catalog component."
    )
  }
  return type
}

async function* streamTsxView<C extends CatalogConfig>(
  chunks: TsxChunkSource,
  options: StreamTsxViewOptions<C>
): AsyncGenerator<ViewStreamEvent<C>> {
  const { catalog, data, limits, signal } = options
  // Reject invalid limits before the producer starts, as compile would.
  tsxPrefixLength("", limits)
  const pending = pendingType(catalog, options.pending)
  const maxLength = limits?.maxSourceLength ?? DEFAULT_SOURCE_LENGTH
  let source = ""
  let shown = 0
  let measuring = true
  let next = FRAME_INTERVAL

  // A frame never calls the host, so it cannot suspend. It stays silent
  // until the view and its paired state exports have arrived.
  function frame(text: string): ViewStreamEvent<C> | undefined {
    try {
      const view = compileView(text, options, { pending })
      const tree = renderView(view, data, view.initialState?.(data))
      return { type: "frame", tree }
    } catch (error) {
      return error === pendingExport
        ? undefined
        : { type: "frame-error", error: formatRenderError(error) }
    }
  }

  try {
    for await (const chunk of chunksOf(chunks, signal)) {
      // Keep one character past the limit, so the frames emitted before
      // SOURCE_LIMIT do not depend on chunking.
      source += chunk.slice(0, maxLength + 1 - source.length)
      // Measure the whole source at fixed offsets that text already follows,
      // so the frames depend only on the text. A failed measure stops them.
      while (measuring && next < source.length && !signal?.aborted) {
        const end = next
        next += Math.max(FRAME_INTERVAL, Math.ceil(end / 2))
        let length: number
        try {
          length = tsxPrefixLength(source.slice(0, end), limits)
        } catch (error) {
          measuring = false
          yield { type: "frame-error", error: formatRenderError(error) }
          break
        }
        if (length > shown) {
          shown = length
          const event = frame(source.slice(0, length))
          if (event === undefined) {
            continue
          }
          if (
            event.type === "frame-error" &&
            event.error.category === "limit"
          ) {
            measuring = false
          }
          yield event
        }
      }
      if (signal?.aborted) {
        return
      }
      if (source.length > maxLength) {
        const error = new TsxSectionError(
          "SOURCE_LIMIT",
          "",
          `The TSX stream exceeds ${maxLength} characters.`
        )
        yield { type: "error", error: formatRenderError(error) }
        return
      }
    }
  } catch (error) {
    if (!signal?.aborted) {
      yield { type: "error", error: formatStreamError(error) }
    }
    return
  }
  if (signal?.aborted) {
    return
  }
  let view: CompiledTsxView<C> | undefined
  const result = await settle(signal, () =>
    evaluateUntilSettled(() => {
      view ??= compileView(source, options)
      const state = view.initialState?.(data)
      return { view, tree: renderView(view, data, state) }
    }, signal)
  )
  if (signal?.aborted) {
    return
  }
  yield "error" in result
    ? { type: "error", error: formatRenderError(result.error) }
    : { type: "view", view: result.value.view, tree: result.value.tree }
}

type SnapshotStream = {
  readonly chunks: AsyncIterable<string>
  /** Push the latest whole text. Returns false when it does not extend the
   * previous text or the stream has finished. */
  push(snapshot: string): boolean
  /** Finish the stream after the pushed text. */
  end(): void
  /** Fail the stream's pending and next read with `reason`. */
  abort(reason?: unknown): void
}

// Adapt whole-text snapshots, such as a streamed tool-call argument, to the
// chunks `streamTsxView` reads. Each push queues only the appended text.
function createSnapshotStream(): SnapshotStream {
  let text = ""
  let queue: string[] = []
  let waiters: {
    resolve: (result: IteratorResult<string>) => void
    reject: (reason: unknown) => void
  }[] = []
  let state: "open" | "ended" | "aborted" | "closed" = "open"
  let failure: unknown
  const done = { done: true, value: undefined } as const

  function close() {
    state = "closed"
    text = ""
    queue = []
    for (const waiter of waiters.splice(0)) {
      waiter.resolve(done)
    }
  }

  const iterator: AsyncIterator<string> = {
    next() {
      const value = queue.shift()
      if (value !== undefined) {
        return Promise.resolve({ done: false, value })
      }
      if (state === "aborted") {
        close()
        return Promise.reject(failure)
      }
      if (state !== "open") {
        return Promise.resolve(done)
      }
      return new Promise((resolve, reject) => {
        waiters.push({ resolve, reject })
      })
    },
    return() {
      close()
      return Promise.resolve(done)
    },
  }

  return {
    chunks: { [Symbol.asyncIterator]: () => iterator },
    push(snapshot) {
      if (state !== "open" || !snapshot.startsWith(text)) {
        return false
      }
      if (snapshot.length > text.length) {
        const value = snapshot.slice(text.length)
        text = snapshot
        const waiter = waiters.shift()
        if (waiter === undefined) {
          queue.push(value)
        } else {
          waiter.resolve({ done: false, value })
        }
      }
      return true
    },
    end() {
      if (state === "open") {
        state = "ended"
        text = ""
        for (const waiter of waiters.splice(0)) {
          waiter.resolve(done)
        }
      }
    },
    abort(reason = new Error("The snapshot stream was aborted.")) {
      if (state !== "open") {
        return
      }
      const waiter = waiters.shift()
      if (waiter === undefined) {
        state = "aborted"
        failure = reason
        queue = []
        text = ""
      } else {
        close()
        waiter.reject(reason)
      }
    },
  }
}

export {
  createSnapshotStream,
  evaluateSections,
  formatStreamError,
  parseTsxSections,
  sectionByteLimit,
  streamTsxSections,
  streamTsxView,
}
export type { SnapshotStream }
