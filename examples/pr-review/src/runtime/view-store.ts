import { jsxElements } from "@ts0/core/source"
import { formatSelectionContext } from "@ts0/ai/react"
import type { ViewDocument } from "@ts0/ai/react"
import type { Data, JsxElementSpan, SourceSpan } from "@ts0/core"
import {
  createSnapshotStream,
  formatRenderError,
  streamTsxView,
} from "@ts0/react"
import type {
  Command,
  NodeAttributes,
  RenderErrorInfo,
  ValidatedElementNode,
  ValidatedTreeNode,
} from "@ts0/react"
import type { CompiledUiSdkView } from "@ts0/ui-sdk"
import type { SummaryRequestInput } from "@/components/github/summary-request"
import { mockPr } from "../data/mock-pr.ts"
import { compilePrView, PR_CORE_LIMITS, prCatalog } from "./catalog.ts"
import { PRESETS } from "./presets/index.ts"
import type { PrViewData } from "./prompt.ts"
import { READS_MODULE_NAME, readsModuleSource } from "./reads-module.ts"
import {
  CreditLimitError,
  createSummarizeBoundary,
} from "./summarize-boundary.ts"
import { summaryKey } from "./summary-key.ts"
import type { PullRequest, RuntimeMetrics, SummaryEntry } from "./types.ts"

const maxHistory = 30
type StoredView = { id: string; name: string; saved: string }

type SelectionChip = {
  /** Such as "Card in FileList". Never shows source text. */
  readonly label: string
  readonly tag: string
  readonly line: number
  readonly column: number
  readonly module?: string
}

type Selection = {
  readonly chip: SelectionChip
  readonly layers: readonly {
    readonly name: string
    readonly position: JsxElementSpan
  }[]
  readonly active: number
  /** Source context for the model, attached to the user's next message. */
  readonly context: string
}

type StreamPreview = {
  readonly tree: ValidatedTreeNode | undefined
  readonly error: RenderErrorInfo | undefined
  readonly done: boolean
}

type PrViewSnapshot = {
  readonly activeViewId: string
  readonly viewEpoch: number
  readonly views: readonly { id: string; name: string; builtin: boolean }[]
  readonly dirty: boolean
  readonly source: string
  /** Advances on every change, including undo and redo. */
  readonly revision: number
  readonly presetId: string | undefined
  /** The last view that compiled and rendered, for `viewRevision`. */
  readonly view: CompiledUiSdkView | undefined
  readonly viewRevision: number | undefined
  /** Why the current source has no view, if it failed. */
  readonly error: RenderErrorInfo | undefined
  readonly data: PrViewData
  readonly summaryEpoch: number
  readonly metrics: RuntimeMetrics
  readonly stream: StreamPreview | undefined
  readonly selection: Selection | undefined
  readonly canUndo: boolean
  readonly canRedo: boolean
}

type PrViewStoreOptions = {
  readonly source: string
  readonly presetId?: string
  readonly pr?: PullRequest
  readonly boundary?: ReturnType<typeof createSummarizeBoundary>
  /** Copies text for the `copyText` command. */
  readonly copyText?: (text: string) => void
  readonly now?: () => number
}

type HistoryEntry = { readonly source: string; readonly presetId?: string }

function lineCount(source: string): number {
  return source.split("\n").length
}

/** The PR text a summary reads: the named files' patches, or an overview. */
function summaryInput(
  pr: PullRequest,
  { files, input }: Pick<SummaryRequestInput, "files" | "input">
): string {
  const selected = files?.length
    ? pr.files.filter((file) => files.includes(file.path))
    : []
  const parts = selected.length
    ? selected.map(
        (file) => `--- ${file.path} (${file.category})\n${file.patch}`
      )
    : [
        `${pr.title}\n${pr.description}`,
        ...pr.files.map(
          (file) =>
            `${file.path} (${file.category}, +${file.additions} -${file.deletions})`
        ),
      ]
  return [...parts, ...(input ? [input] : [])].join("\n\n")
}

function encodeSpan(span: JsxElementSpan): string {
  return JSON.stringify(span)
}

function point(value: unknown): value is SourceSpan {
  if (typeof value !== "object" || value === null) {
    return false
  }
  const { line, column, module } = value as Record<string, unknown>
  return (
    Number.isInteger(line) &&
    Number.isInteger(column) &&
    (module === undefined || typeof module === "string")
  )
}

function decodeSpan(text: string): JsxElementSpan | undefined {
  try {
    const span: unknown = JSON.parse(text)
    if (!point(span)) {
      return undefined
    }
    const { callSites } = span as { callSites?: unknown }
    return callSites === undefined ||
      (Array.isArray(callSites) && callSites.every(point))
      ? (span as JsxElementSpan)
      : undefined
  } catch {
    return undefined
  }
}

function createPrViewStore({
  source: initialSource,
  presetId: initialPreset,
  pr = mockPr,
  boundary = createSummarizeBoundary(),
  copyText = (text) =>
    void globalThis.navigator?.clipboard
      ?.writeText(text)
      .catch(() => undefined),
  now = () => performance.now(),
}: PrViewStoreOptions) {
  const listeners = new Set<() => void>()
  let history: HistoryEntry[] = [
    { source: initialSource, presetId: initialPreset },
  ]
  let activeViewId = initialPreset ?? "default"
  let viewEpoch = 0
  let savedViews: StoredView[] = []
  const drafts = new Map<string, { history: HistoryEntry[]; index: number }>()
  let storage: Pick<Storage, "getItem" | "setItem"> | undefined
  const storageKey = `ts0:pr-views:1:${encodeURIComponent(pr.repo)}:${pr.number}`
  let index = 0
  let revision = 0
  let summaries: Record<string, SummaryEntry> = {}
  let data: PrViewData = { pr, summaries }
  let summaryEpoch = 0
  const inFlight = new Set<string>()
  let localInteractions = 0
  let llmStreamMs: number | null = null
  let stream:
    | {
        push(snapshot: string): boolean
        end(): void
        readonly done: Promise<void>
        abort(): void
        readonly startedAt: number
      }
    | undefined
  let snapshot: PrViewSnapshot

  function emit() {
    for (const listener of listeners) {
      listener()
    }
  }

  function update(next: Partial<PrViewSnapshot>) {
    snapshot = {
      ...snapshot,
      ...next,
      metrics: {
        ...snapshot.metrics,
        ...next.metrics,
        localInteractions,
        llmStreamMs,
      },
    }
    emit()
  }

  function measure(source: string) {
    const start = now()
    try {
      const view = compilePrView(source)
      const compiled = now()
      const compiledView = view.view
      const { metrics } =
        compiledView.initialState === undefined
          ? compiledView.renderWithMetrics(data as Data)
          : compiledView.renderWithMetrics(
              data as Data,
              compiledView.initialState(data as Data)
            )
      const rendered = now()
      return {
        view,
        error: undefined,
        metrics: {
          compileMs: compiled - start,
          renderMs: rendered - compiled,
          totalMs: rendered - start,
          loc: lineCount(source),
          ...metrics,
          localInteractions,
          llmStreamMs,
          vmRoundTrips: 0,
        },
      }
    } catch (error) {
      const failed = now()
      return {
        view: undefined,
        error: formatRenderError(error),
        metrics: {
          compileMs: failed - start,
          renderMs: 0,
          totalMs: failed - start,
          loc: lineCount(source),
          localInteractions,
          llmStreamMs,
          vmRoundTrips: 0,
        },
      }
    }
  }

  function state(
    entry: HistoryEntry,
    previous: PrViewSnapshot | undefined
  ): PrViewSnapshot {
    const measured = measure(entry.source)
    return {
      activeViewId,
      viewEpoch,
      views: [
        ...PRESETS.map((p) => ({ id: p.id, name: p.label, builtin: true })),
        ...savedViews.map((v) => ({ id: v.id, name: v.name, builtin: false })),
      ],
      dirty:
        entry.source !==
        (savedViews.find((v) => v.id === activeViewId)?.saved ??
          PRESETS.find((p) => p.id === activeViewId)?.source ??
          initialSource),
      source: entry.source,
      revision,
      presetId: entry.presetId,
      view: measured.view ?? previous?.view,
      viewRevision: measured.view ? revision : previous?.viewRevision,
      error: measured.error,
      data,
      summaryEpoch,
      metrics: measured.metrics,
      stream: undefined,
      selection: undefined,
      canUndo: index > 0,
      canRedo: index < history.length - 1,
    }
  }

  function show(entry: HistoryEntry) {
    revision = revision + 1
    stream?.abort()
    stream = undefined
    inFlight.clear()
    // A new view may retry summaries that failed under the previous one. A
    // summary it inherits cost it nothing, so it reads as cached.
    summaries = Object.fromEntries(
      Object.entries(summaries).flatMap(([id, entry]) =>
        entry.status === "ready"
          ? [
              [
                id,
                {
                  status: "ready",
                  data: { ...entry.data, cached: true, creditsCharged: 0 },
                } satisfies SummaryEntry,
              ],
            ]
          : []
      )
    )
    data = { pr, summaries }
    snapshot = state(entry, snapshot)
    persist()
    emit()
  }

  snapshot = state(history[0]!, undefined)

  function persist() {
    drafts.set(activeViewId, { history, index })
    try {
      storage?.setItem(
        storageKey,
        JSON.stringify({
          activeViewId,
          savedViews,
          drafts: Object.fromEntries(
            [...drafts].map(([id, draft]) => [
              id,
              draft.history[draft.index]!.source,
            ])
          ),
        })
      )
    } catch {
      /* Storage can be unavailable or full. Keep the in-memory drafts. */
    }
  }

  function selectView(id: string) {
    if (id === activeViewId) {
      return
    }
    const view = savedViews.find((v) => v.id === id)
    const preset = PRESETS.find((p) => p.id === id)
    if (!view && !preset) {
      return
    }
    drafts.set(activeViewId, { history, index })
    activeViewId = id
    viewEpoch += 1
    const draft = drafts.get(id)
    history = draft?.history ?? [
      { source: view?.saved ?? preset!.source, presetId: preset?.id },
    ]
    index = draft?.index ?? 0
    show(history[index]!)
  }

  function saveAs(name: string) {
    name = name.trim().slice(0, 100)
    if (!name) {
      return
    }
    const id = `saved:${globalThis.crypto.randomUUID()}`
    savedViews = [...savedViews, { id, name, saved: snapshot.source }]
    selectView(id)
  }

  function updateView() {
    if (!savedViews.some((v) => v.id === activeViewId)) {
      return
    }
    savedViews = savedViews.map((v) =>
      v.id === activeViewId ? { ...v, saved: snapshot.source } : v
    )
    snapshot = { ...snapshot, dirty: false }
    persist()
    emit()
  }

  function restore(storageImpl: Pick<Storage, "getItem" | "setItem">) {
    if (storage) {
      return
    }
    storage = storageImpl
    try {
      const raw = storage.getItem(storageKey)
      if (!raw || raw.length > 5_000_000) {
        return
      }
      const value = JSON.parse(raw)
      if (
        !value ||
        !Array.isArray(value.savedViews) ||
        value.savedViews.length > 100 ||
        !value.drafts ||
        typeof value.drafts !== "object"
      ) {
        return
      }
      const ids = new Set(PRESETS.map((p) => String(p.id)))
      for (const v of value.savedViews) {
        if (
          !v ||
          typeof v.id !== "string" ||
          !v.id.startsWith("saved:") ||
          ids.has(v.id) ||
          typeof v.name !== "string" ||
          !v.name.trim() ||
          v.name.length > 100 ||
          typeof v.saved !== "string"
        ) {
          return
        }
        ids.add(v.id)
      }
      savedViews = value.savedViews
      for (const id of ids) {
        const source = value.drafts[id]
        if (typeof source === "string") {
          drafts.set(id, {
            history: [
              { source, presetId: PRESETS.find((p) => p.id === id)?.id },
            ],
            index: 0,
          })
        }
      }
      const id = ids.has(value.activeViewId) ? value.activeViewId : activeViewId
      activeViewId = id
      const draft = drafts.get(id)
      history = draft?.history ?? [
        {
          source:
            savedViews.find((v) => v.id === id)?.saved ??
            PRESETS.find((p) => p.id === id)!.source,
          presetId: PRESETS.find((p) => p.id === id)?.id,
        },
      ]
      index = 0
      viewEpoch += 1
      show(history[0]!)
    } catch {
      /* Ignore malformed or inaccessible browser storage. */
    }
  }

  function resetView() {
    const preset = PRESETS[0]!
    selectView(preset.id)
    setSource(preset.source, preset.id)
  }

  /** Commit a new source as the next revision. */
  function setSource(source: string, presetId = snapshot.presetId) {
    history = [...history.slice(0, index + 1), { source, presetId }].slice(
      -maxHistory
    )
    index = history.length - 1
    show(history[index]!)
  }

  function undo() {
    if (index > 0) {
      index = index - 1
      show(history[index]!)
    }
  }

  function redo() {
    if (index < history.length - 1) {
      index = index + 1
      show(history[index]!)
    }
  }

  function setSummary(key: string, entry: SummaryEntry) {
    summaries = { ...summaries, [key]: entry }
    data = { pr, summaries }
    update({ data })
  }

  /** Called by `<SummaryRequest>` once it mounts in the live view. */
  function requestSummary(request: SummaryRequestInput) {
    const { id, focus, files, input } = request
    const key = summaryKey(id, focus, files, input)
    if (Object.hasOwn(summaries, key) || inFlight.has(key)) {
      return
    }
    inFlight.add(key)
    const requested = revision
    const epoch = summaryEpoch
    boundary
      .summarize(summaryInput(pr, request), focus, requested)
      .then(
        (result): SummaryEntry => ({ status: "ready", data: result }),
        (error: unknown): SummaryEntry => ({
          status: "error",
          code:
            error instanceof CreditLimitError ? error.code : "REQUEST_FAILED",
          message:
            error instanceof Error ? error.message : "The summary failed.",
        })
      )
      .then((entry) => {
        if (revision !== requested || summaryEpoch !== epoch) {
          return
        }
        inFlight.delete(key)
        setSummary(key, entry)
      })
  }

  function resetSummaries() {
    summaryEpoch += 1
    inFlight.clear()
    summaries = {}
    data = { pr, summaries }
    update({ data, summaryEpoch })
  }

  /** The catalog commands a guest binds with `onCommand`. */
  function onCommand(command: Command) {
    const payload = command.payload ?? {}
    if (command.type === "copyText" && typeof payload.text === "string") {
      copyText(payload.text)
      return true
    }
    if (
      command.type === "requestSummary" &&
      typeof payload.id === "string" &&
      typeof payload.focus === "string"
    ) {
      const files = Array.isArray(payload.files)
        ? payload.files.filter((file) => typeof file === "string")
        : undefined
      const key = summaryKey(payload.id, payload.focus, files)
      const { [key]: _dropped, ...rest } = summaries
      summaries = rest
      requestSummary({ id: payload.id, focus: payload.focus, files })
      return true
    }
    return false
  }

  /** Pass to `Ts0View` as `onStateChange`: guest actions never reach the VM host. */
  function onStateChange() {
    localInteractions = localInteractions + 1
    update({})
  }

  /** Pass to `Ts0View` as `nodeAttributes`. It marks each element's source. */
  function nodeAttributes(
    node: ValidatedElementNode
  ): NodeAttributes | undefined {
    const span = snapshot.view?.view.sourceOf(node)
    return span === undefined || node.type === null
      ? undefined
      : { "data-ts0-node": encodeSpan(span), "data-ts0-tag": node.type }
  }

  let pickedElement: Element | undefined

  function selectLayer(
    active: number,
    layers = snapshot.selection?.layers
  ): Selection | undefined {
    const layer = layers?.[active]
    if (!layer || snapshot.stream?.tree !== undefined) {
      return undefined
    }
    const described = formatSelectionContext({
      source: snapshot.source,
      modules: { [READS_MODULE_NAME]: readsModuleSource },
      target: { position: layer.position },
      related: null,
    })
    if (!described) {
      clearSelection()
      return undefined
    }
    const { line, column, module } = layer.position
    const selection: Selection = {
      layers,
      active,
      chip: {
        label: described.declaration
          ? `${layer.name} in ${described.declaration}`
          : layer.name,
        tag: layer.name,
        line,
        column,
        ...(module !== undefined && { module }),
      },
      context: described.context,
    }
    update({ selection })
    return selection
  }

  /** Like /story, repeated picks descend from the outer usage to the leaf. */
  function inspect(target: Element | null): Selection | undefined {
    if (
      snapshot.stream?.tree !== undefined ||
      snapshot.viewRevision !== snapshot.revision
    ) {
      return undefined
    }
    const element = target?.closest("[data-ts0-node]")
    const span = decodeSpan(element?.getAttribute("data-ts0-node") ?? "")
    if (!element || !span) {
      return undefined
    }
    if (element === pickedElement && snapshot.selection) {
      return selectLayer(
        Math.min(
          snapshot.selection.active + 1,
          snapshot.selection.layers.length - 1
        )
      )
    }
    const positions = [...(span.callSites ?? [])].reverse().concat(span)
    const layers = positions.map((position) => {
      const source =
        position.module === undefined
          ? snapshot.source
          : position.module === READS_MODULE_NAME
            ? readsModuleSource
            : undefined
      const authored =
        source === undefined
          ? undefined
          : jsxElements(source, { jsx: true }).find(
              (entry) =>
                entry.line === position.line && entry.column === position.column
            )
      return authored && { name: authored.name, position }
    })
    if (layers.some((layer) => !layer)) {
      return undefined
    }
    pickedElement = element
    return selectLayer(0, layers as NonNullable<(typeof layers)[number]>[])
  }

  function clearSelection() {
    pickedElement = undefined
    update({ selection: undefined })
  }

  async function run(
    chunks: AsyncIterable<string>,
    signal: AbortSignal,
    startedAt: number
  ) {
    for await (const event of streamTsxView(chunks, {
      catalog: prCatalog,
      data: data as Data,
      limits: PR_CORE_LIMITS,
      modules: { [READS_MODULE_NAME]: readsModuleSource },
      pending: "Pending",
      signal,
    })) {
      if (signal.aborted) {
        return
      }
      const previous = snapshot.stream
      if (event.type === "frame") {
        update({ stream: { tree: event.tree, error: undefined, done: false } })
      } else if (event.type === "frame-error") {
        update({
          stream: { tree: previous?.tree, error: event.error, done: false },
        })
      } else {
        llmStreamMs = now() - startedAt
        update({
          stream:
            event.type === "view"
              ? { tree: event.tree, error: undefined, done: true }
              : { tree: previous?.tree, error: event.error, done: true },
        })
      }
    }
  }

  function startStream(startedAt: number) {
    const chunks = createSnapshotStream()
    const controller = new AbortController()
    const done = run(chunks.chunks, controller.signal, startedAt).catch(
      (error) => {
        if (!controller.signal.aborted) {
          update({
            stream: {
              tree: undefined,
              error: formatRenderError(error),
              done: true,
            },
          })
        }
      }
    )
    return {
      push: chunks.push,
      end: chunks.end,
      done,
      abort() {
        controller.abort()
        chunks.end()
      },
      startedAt,
    }
  }

  /**
   * Show a preview of a `write_view` source as it streams. Pass the whole
   * partial source each time. A source that does not extend the previous one
   * restarts the preview.
   */
  function streamSource(partial: string) {
    if (stream === undefined) {
      stream = startStream(now())
      update({ stream: { tree: undefined, error: undefined, done: false } })
    }
    if (!stream.push(partial)) {
      const { startedAt } = stream
      stream.abort()
      stream = startStream(startedAt)
      stream.push(partial)
    }
  }

  /** The model finished the source. The preview settles on the final view. */
  function endStream(source?: string) {
    if (stream !== undefined && source !== undefined) {
      streamSource(source)
    }
    stream?.end()
    return stream?.done
  }

  /** Drop the preview, such as after the tool call commits or fails. */
  function clearStream() {
    stream?.abort()
    stream = undefined
    update({ stream: undefined })
  }

  const document: ViewDocument = {
    read: () => ({ revision: snapshot.revision, source: snapshot.source }),
    commit(expectedRevision, next) {
      if (expectedRevision !== snapshot.revision) {
        return false
      }
      setSource(next.source)
      return true
    },
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getSnapshot: () => snapshot,
    setSource,
    selectView,
    saveAs,
    updateView,
    restore,
    resetView,
    undo,
    redo,
    requestSummary,
    resetSummaries,
    onCommand,
    onStateChange,
    nodeAttributes,
    inspect,
    selectLayer,
    clearSelection,
    streamSource,
    endStream,
    clearStream,
    document,
  }
}

type PrViewStore = ReturnType<typeof createPrViewStore>

export { createPrViewStore, summaryInput }
export type {
  PrViewSnapshot,
  PrViewStore,
  PrViewStoreOptions,
  Selection,
  SelectionChip,
  StreamPreview,
}
