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
import type { ToolSet } from "ai"
import { z } from "zod"
import { auditViewLayout } from "./layout-audit.js"
import type { ViewLayoutInput } from "./layout-audit.js"
import { createTs0ViewTools } from "./react.js"
import type { Ts0ViewToolsOptions } from "./react.js"
import { entryExport, runError, runFailure, runResult } from "./run-tool.js"
import {
  applyElementEdit,
  applySourceEdits,
  commitFailure,
  componentList,
  computeStyles,
  ownModule,
  parseElementEdit,
  readFiles,
  sourceLines,
  toolFailure as failure,
  untilAborted,
} from "./source-tools.js"
import type {
  ViewCommitResult,
  ViewDocument,
  ViewRefusal,
  ViewSnapshot,
  ViewStyles,
} from "./source-tools.js"
import {
  admitCapturedImages,
  captureLimits,
  count,
  imageOf,
  isRecord,
  resultLimit,
  utf8Length,
  viewScriptSchema,
  viewScriptToModelOutput,
} from "./view-script-schema.js"
import type {
  CaptureLimits,
  CapturedImage,
  ImageMediaType,
  ModelOutputLimits,
  ScriptError,
  ViewScriptSchemaOptions,
  ViewportSize,
} from "./view-script-schema.js"
import { inputIssues, viewToolSchemas } from "./view-tool-schemas.js"

type ViewScriptInput = {
  readonly source: string
  readonly exportName?: string
  readonly snippets?: Readonly<Record<string, string>>
}

type ViewScriptSuccess = {
  readonly ok: true
  readonly value?: Data
  readonly undefined?: true
  readonly budget: TaskMetrics
  /** True only when the host published the draft staged by `commit()`. */
  readonly committed: boolean
  /** The published view's layout audit at each viewport, with a preview. */
  readonly layout?: readonly LayoutAudit[]
  readonly captures?: readonly CapturedImage[]
}

type ViewScriptFailure = {
  readonly ok: false
  /** A failed run never publishes the draft. */
  readonly committed: false
  readonly error: ScriptError
  readonly captures?: readonly CapturedImage[]
}

type ViewScriptOutput = ViewScriptSuccess | ViewScriptFailure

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

type LayoutIssueKind =
  "overflow-x" | "clipped" | "spill" | "zero-size" | "overlap" | "small-text"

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
  /** The element's text, whitespace collapsed, at most 80 characters. */
  readonly text?: string
  readonly source?: SourceLocation
}

/**
 * A saved view's layout audit at one viewport, or the error that stopped it.
 * Its issues carry no `instanceId`.
 */
type LayoutAudit =
  | {
      readonly viewport: ViewportSize
      readonly issues: readonly LayoutIssue[]
      readonly truncated?: true
    }
  | {
      readonly viewport: ViewportSize
      readonly error: { readonly code: string; readonly message: string }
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

  /**
   * Captures the whole view at its full content height, or with `target`
   * (an `instanceId` from `query()` or a CSS selector) one element's box.
   * `dpr` is the device pixel ratio the capture used. Without `dpr` or
   * `quality`, the image fits in `maxBytes` base64 bytes or the capture fails.
   */
  capture(opts?: {
    readonly target?: string
    readonly label?: string
    readonly dpr?: number
    readonly format?: "webp" | "jpeg" | "png"
    readonly quality?: number
    readonly maxBytes?: number
    readonly signal?: AbortSignal
  }): Promise<
    | {
        readonly ok: true
        readonly image: CapturedImage
        readonly dpr: number
      }
    | PreviewFailure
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
  /**
   * The viewports a committed script's layout audit runs at. Defaults to one
   * 1280×800 viewport.
   */
  readonly viewports?: readonly ViewportSize[]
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
  target: selector.optional(),
  label: z.string().max(200).optional(),
  dpr: z.number().positive().max(4).optional(),
  format: z.enum(["webp", "jpeg", "png"]).optional(),
  quality: z.number().min(0).max(1).optional(),
})
const maxSearchMatches = 50
const maxModules = 64

// The host passes snippets as the selected task's only argument. An unbound
// read is either a task without that parameter or a helper that was not
// given it, and one sentence names both repairs without naming the export.
function scriptError(error: unknown) {
  const failure = runError(error)
  if (failure.error.message.startsWith('Unknown identifier "snippets".')) {
    failure.error.message +=
      " The host passes snippets as the exported task's first argument: declare that parameter, and pass snippets to any helper that reads it."
  }
  return failure
}

function scriptFailure(code: string, message: string): ViewScriptFailure {
  return { ...runFailure(code, message), committed: false }
}

function parsed<T>(schema: z.ZodType<T>, input: unknown) {
  const result = schema.safeParse(input)
  return result.success
    ? ({ ok: true, data: result.data } as const)
    : failure("INVALID_TOOL_INPUT", inputIssues(schema, input, result.error))
}

function renderError(error: unknown) {
  const { code, message, span } = formatRenderError(error)
  return { code, message, line: 1, column: 1, ...span }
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

function monotonicNow() {
  return typeof performance !== "undefined" &&
    typeof performance.now === "function"
    ? performance.now()
    : Date.now()
}

function createTs0ViewScriptTools({
  catalog,
  data,
  limits,
  document,
  preview,
  hasPreview = preview !== undefined,
  viewports,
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
  const schema = viewScriptSchema({
    module: catalog.module,
    toolName,
    hasPreview,
    viewports,
    maxResultBytes,
    maxCaptures,
    maxCaptureBytes,
  })
  const scriptInput = schema.tools[toolName].inputSchema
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
      return scriptFailure(
        "INVALID_TOOL_INPUT",
        inputIssues(scriptInput, input, request.error)
      )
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
    const { source, exportName, snippets = {} } = request.data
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
      const snapshot = await untilAborted(() => target.read(), runSignal)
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
      let pendingView: CompiledDraftView | undefined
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
          return failure(
            applied.code,
            applied.code === "ELEMENT_NOT_FOUND"
              ? `${applied.message} Call listElements() for current lines.`
              : applied.message
          )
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
        const { module, edits } = request.data
        const text = file(module)
        if (text === undefined) {
          return unknownModule()
        }
        const match = applySourceEdits(text, edits, limits?.maxSourceLength)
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

      function restore(checkpoint: unknown) {
        const id = isRecord(checkpoint) ? checkpoint.id : undefined
        const saved = typeof id === "string" ? checkpoints.get(id) : undefined
        if (!saved) {
          return failure(
            "CHECKPOINT_NOT_FOUND",
            "Pass the result of checkpoint()."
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
        pendingView = (evaluate() as Evaluation).compiled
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
        const remaining = captureBounds.maxCaptureBytes - captureBytes
        const reply = await session.capture({
          ...request.data,
          maxBytes: remaining,
          signal,
        })
        if (!reply.ok) {
          return plainData(reply)
        }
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
          dpr: reply.dpr,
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
          listComponents: effect((input) => {
            const request = parsed(
              viewToolSchemas.list_components.inputSchema,
              input ?? {}
            )
            return request.ok
              ? componentList(catalog, componentNotes, request.data.prefix)
              : request
          }),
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
        [snippets],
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
      // The published view's audit never turns the run into a failure.
      const layout =
        targetPreview &&
        (await auditViewLayout(targetPreview, {
          view: pendingView!.view,
          data,
          ...(pendingView!.components && {
            components: pendingView!.components,
          }),
          ...(pendingView!.styles && { styles: pendingView!.styles }),
          viewports,
          signal: runSignal,
        }))
      return attach({ ...result, committed: true, ...(layout && { layout }) })
    } catch (error) {
      return attach(
        runSignal.aborted
          ? aborted()
          : { ...scriptError(error), committed: false as const }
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

  const instructions = [schema.instructions, guestReference].join("\n\n")
  const tools: ToolSet = {
    [toolName]: {
      ...schema.tools[toolName],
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
      : direct.execute(tool, input, target, targetPreview, signal)
  }

  const instructions = [
    `Use ${name("write_view")} to generate a whole view or rewrite it, and ${name("edit_element")} or ${name("edit_view")} for changes to code that already exists; one ${name("edit_view")} call saves all its edits together, such as a new component and its first use. Use ${scriptToolName} only when the edits need logic, such as a loop or a condition over the source${hasPreview ? ", or a check in the live preview before they are saved" : ""}.${hasPreview ? ` Every saved write, direct or scripted, returns its layout audit, so a layout change needs no script.` : ""}`,
    direct.instructions,
    viewScriptSchema({
      module: options.catalog.module,
      toolName: scriptToolName,
      hasPreview,
      viewports: options.viewports,
    }).instructions,
  ].join("\n\n")
  return {
    tools: { ...direct.tools, ...script.tools } as ToolSet,
    execute,
    instructions,
  }
}

export {
  admitCapturedImages,
  auditViewLayout,
  createTs0ViewAuthoringTools,
  createTs0ViewScriptTools,
  viewScriptSchema,
  viewScriptToModelOutput,
}
export type {
  CaptureLimits,
  CapturedImage,
  CompiledDraftView,
  ImageMediaType,
  InteractAction,
  LayoutAudit,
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
  ViewCommitResult,
  ViewDocument,
  ViewFiles,
  ViewLayoutInput,
  ViewportSize,
  ViewRefusal,
  ViewScriptFailure,
  ViewScriptInput,
  ViewScriptOutput,
  ViewScriptSchemaOptions,
  ViewScriptSuccess,
  ViewSnapshot,
  ViewStyles,
}
