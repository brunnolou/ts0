import type { CallMetrics, Data } from "@ts0/core"
import { formatRenderError, streamTsxView } from "@ts0/react"
import type { JsxEdit } from "@ts0/core/source"
import type {
  Action,
  CompiledTsxView,
  ReactRegistry,
  TsxChunkSource,
  ValidatedTreeNode,
} from "@ts0/react"
import type { ViewRefusal } from "@ts0/ai/view-script"
import { compileUiSdkView } from "@ts0/ui-sdk"
import { catalog, components, storyComponents, ui } from "./catalog"
import { datasets } from "./datasets"
import { createGuestCss, InvalidClass } from "./guest-css"
import { collectGuestFonts } from "./guest-fonts"
import type { GuestFontId } from "./guest-fonts"
import seedSource from "./seed-story.tsx?raw"
import { storyChanges } from "./story-changes"
import { carryInspections, fileElements } from "./story-elements"
import {
  applyElementEdit,
  applySourceEdits,
  editErrorMessage,
  sourceLines,
} from "@ts0/ai/react"
import type { ElementEdit, SourceEdit } from "@ts0/ai/react"
import { replaceText } from "./text-edit"
import type { TextEdit } from "./text-edit"

type StoryState = Readonly<Record<string, Data>>
type StoryError = {
  code: string
  message: string
  line: number | null
  column: number | null
  module?: string
}
// `kept` reports state carried across an edit. `skipped` counts revisions that
// no longer admit and were passed over by undo or redo.
type StoryFailure = { ok: false; error: StoryError }
type ElementFeedback = { lineDelta: number; line?: number; endLine?: number }
type StoryResult =
  | {
      ok: true
      kept?: true
      skipped?: number
      elementFeedback?: ElementFeedback
    }
  | StoryFailure
type StoryModules = Readonly<Record<string, string>>
type StoryDraftFiles = {
  readonly source: string
  readonly modules?: StoryModules
}
type StoryFiles = {
  readonly source: string
  readonly moduleSources: StoryModules
}
type StoryMatchEdit = {
  edits: readonly SourceEdit[]
  module?: string
}
// A whole draft, such as a view script commits. It is stale only when the
// story moved past `revision`.
type StoryFilesChange = {
  revision: number
  source: string
  modules: StoryModules
}
type StoryChange =
  | { source: string }
  | StoryMatchEdit
  | { element: ElementEdit; module?: string }
  | StoryFilesChange
type StoryFrame = {
  readonly tree: StoryTree
  readonly components: ReactRegistry
  readonly css: string
  readonly fonts: readonly GuestFontId[]
}
type StoryProposal = {
  ok: true
  frame: StoryFrame
  current: () => boolean
  apply: () => Promise<StoryResult>
}
type StoryEdit = {
  direct?: { module?: string; edit: JsxEdit }
  assistant?: { message?: string; elementFeedback?: ElementFeedback }
}
// A revision's state is admitted again whenever the revision is applied.
type Revision = {
  readonly source: string
  readonly modules?: StoryModules
  readonly state: unknown
  // The assistant message that produced it.
  readonly message?: string
}
type History = { readonly revisions: readonly Revision[]; readonly at: number }
type SavedHistory = History & { readonly stale: boolean }

const maxStateBytes = 16 * 1024
// The oldest revisions go first. The history stays well inside localStorage.
const maxRevisions = 50
const maxHistoryBytes = 512 * 1024
const encoder = new TextEncoder()
const data = { datasets }
const emptyState = Object.freeze({})
const emptyModules: StoryModules = Object.freeze({})
const emptyStorySource =
  "export const View = () => <article><h1>Untitled story</h1></article>"

class StoryAdmissionError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
  }
}

function requireStateObject(value: unknown): asserts value is StoryState {
  const prototype =
    value !== null && typeof value === "object"
      ? Object.getPrototypeOf(value)
      : undefined
  if (prototype !== Object.prototype && prototype !== null) {
    throw new StoryAdmissionError(
      "INVALID_STATE",
      "Story state must be a plain JSON object."
    )
  }
}

function checkStateSize(json: string) {
  if (
    json.length > maxStateBytes ||
    encoder.encode(json).byteLength > maxStateBytes
  ) {
    throw new StoryAdmissionError(
      "INVALID_STATE",
      "Story state must fit in 16 KiB of serialized JSON."
    )
  }
}

function admitGuestState(value: Data): StoryState {
  requireStateObject(value)
  checkStateSize(JSON.stringify(value))
  return value
}

function jsonType(value: unknown) {
  return value === null ? "null" : Array.isArray(value) ? "array" : typeof value
}

// Each key of the new initial state keeps its previous value when that key
// existed with the same JSON type. Any other key takes the new initial value.
function mergeState(previous: StoryState, initial: StoryState) {
  return Object.fromEntries(
    Object.entries(initial).map(([key, value]) => [
      key,
      Object.hasOwn(previous, key) &&
      jsonType(previous[key]) === jsonType(value)
        ? previous[key]
        : value,
    ])
  )
}

function revisionBytes({ source, state, modules }: Revision) {
  return (
    encoder.encode(source).byteLength +
    encoder.encode(JSON.stringify(state)).byteLength +
    (modules ? encoder.encode(JSON.stringify(modules)).byteLength : 0)
  )
}

// Drops the oldest revisions first, then the newest redo, never the current.
function trimHistory(revisions: Revision[], at: number): History {
  let bytes = revisions.reduce(
    (sum, revision) => sum + revisionBytes(revision),
    0
  )
  const over = () => revisions.length > maxRevisions || bytes > maxHistoryBytes
  while (over() && at > 0) {
    bytes -= revisionBytes(revisions.shift()!)
    at--
  }
  while (over() && revisions.length > at + 1) {
    bytes -= revisionBytes(revisions.pop()!)
  }
  return { revisions, at }
}

// The returned view tree counts twice at its peak: live in the VM and as
// its host copy. 96 KiB gives the seed the headroom it had before that.
const limits = { maxSourceLength: 65_536, maxMemory: 98_304 }

function compileStory(source: string, modules: StoryModules) {
  const compiled = compileUiSdkView(source, {
    ui,
    modules,
    limits,
    jsxCallSites: true,
  })
  return {
    view: compiled.view,
    components: storyComponents(compiled.components),
  }
}

function sourceAt(
  { source, moduleSources }: StoryFiles,
  module?: string
): string | undefined {
  return module === undefined
    ? source
    : Object.hasOwn(moduleSources, module)
      ? moduleSources[module]
      : undefined
}

function revisionSources(source: string, modules: StoryModules) {
  return Object.keys(modules).length ? { source, modules } : { source }
}

function sameModules(previous: StoryModules, next: StoryModules) {
  if (previous === next) {
    return true
  }
  const names = Object.keys(previous)
  return (
    names.length === Object.keys(next).length &&
    names.every(
      (name) => Object.hasOwn(next, name) && previous[name] === next[name]
    )
  )
}

function hasActions(tree: ValidatedTreeNode): boolean {
  return (
    tree !== null &&
    typeof tree !== "string" &&
    (tree.actions !== undefined || tree.children.some(hasActions))
  )
}

function initialize(view: CompiledTsxView, savedState?: unknown): StoryState {
  if (view.initialState === undefined) {
    return emptyState
  }
  return savedState === undefined
    ? admitGuestState(view.initialState(data))
    : admitGuestState(view.restoreState(savedState))
}

function describeError(error: unknown, currentBudget: CallMetrics): StoryError {
  if (error instanceof InvalidClass || error instanceof StoryAdmissionError) {
    return {
      code: error instanceof InvalidClass ? "INVALID_CLASS" : error.code,
      message: error.message,
      line: null,
      column: null,
    }
  }
  const { code, message, span } = formatRenderError(error)
  const exportGuidance =
    code === "MISSING_EXPORT"
      ? " Export initialState and reducer together for an interactive story."
      : ""
  const { fuelUsed, maxFuel, peakMemory, maxMemory } = currentBudget
  const budgetMessage =
    code === "MEMORY_LIMIT" || code === "FUEL_EXCEEDED"
      ? `\nThe last accepted view used ${peakMemory.toLocaleString()}/${maxMemory.toLocaleString()} memory units and ${fuelUsed.toLocaleString()}/${maxFuel.toLocaleString()} fuel.\nAggregate before passing data to components, pass fewer rows or columns, or reuse existing calculations.`
      : ""
  return {
    code,
    message: message + exportGuidance + budgetMessage,
    line: span?.line ?? null,
    column: span?.column ?? null,
    ...(span?.module !== undefined && { module: span.module }),
  }
}

function errorText({ code, message, line, column, module }: StoryError) {
  return line === null
    ? `${code} · ${message}`
    : `${code} · ${module === undefined ? "" : `${module}:`}${line}:${column} · ${message}`
}

function storyFailure(code: string, message: string): StoryFailure {
  return { ok: false, error: { code, message, line: null, column: null } }
}

function unknownStoryModule({ moduleSources }: StoryFiles, module: string) {
  return storyFailure(
    "MODULE_NOT_FOUND",
    `No story module named "${module}". Available modules: ${Object.keys(moduleSources).join(", ") || "none"}.`
  )
}

function staleStorySource() {
  return storyFailure(
    "STALE_SOURCE",
    "This change is based on an older version of the story. Read the current source with read_story (pass full: true before write_story) and adapt the requested change to the current source, preserving newer edits."
  )
}

async function createStory(
  source = seedSource,
  savedState?: unknown,
  saved?: SavedHistory,
  modules?: StoryModules
) {
  const initialModules = modules ? Object.freeze({ ...modules }) : emptyModules
  let compiled = compileStory(source, initialModules)
  const state = initialize(compiled.view, savedState)
  const validateClasses = await createGuestCss()
  let snapshot = {
    ...(await evaluate(source, initialModules, state, compiled, 0)),
    history: synced(
      saved ?? {
        revisions: [{ ...revisionSources(source, initialModules), state }],
        at: 0,
      },
      state
    ),
  }
  let initialTree = savedState === undefined ? snapshot.tree : undefined
  // The files the model last read or wrote. Another change makes them stale.
  let seen: (StoryFiles & { full: boolean }) | undefined = saved?.stale
    ? undefined
    : { source, moduleSources: initialModules, full: saved !== undefined }
  const listeners = new Set<() => void>()
  let pending = Promise.resolve()

  // The current revision always carries the live interaction state, and the
  // history stays within its limits as that state grows.
  function synced({ revisions, at }: History, state: StoryState): History {
    return trimHistory(
      revisions.map((revision, index) =>
        index === at ? { ...revision, state } : revision
      ),
      at
    )
  }

  // The styles hook of a compiled draft: its CSS, or the rejected classes.
  async function styles(tree: StoryTree): Promise<string | ViewRefusal> {
    try {
      return await validateClasses(tree)
    } catch (error) {
      if (error instanceof InvalidClass) {
        return { code: "INVALID_CLASS", message: error.message }
      }
      throw error
    }
  }

  async function admitStyles(tree: StoryTree) {
    const css = await validateClasses(tree)
    return { css, fonts: collectGuestFonts(tree) }
  }

  async function evaluate(
    source: string,
    moduleSources: StoryModules,
    state: StoryState,
    { view, components }: ReturnType<typeof compileStory>,
    revision: number,
    changes?: ReadonlySet<string>
  ) {
    const stateful = view.initialState !== undefined
    const start = performance.now()
    const { tree, metrics } = stateful
      ? view.renderWithMetrics(data, state)
      : view.renderWithMetrics(data)
    const renderMs = performance.now() - start
    if (!stateful && hasActions(tree)) {
      throw new StoryAdmissionError(
        "INVALID_STATE_EXPORTS",
        "Views with action handlers must export initialState and reducer."
      )
    }
    return {
      source,
      moduleSources,
      modules: Object.keys(moduleSources),
      state,
      tree,
      components,
      ...(await admitStyles(tree)),
      renderMs,
      metrics,
      revision,
      sourceOf(node: StoryTree) {
        const origin = view.sourceOf(node)
        if (
          origin?.module === undefined ||
          Object.hasOwn(moduleSources, origin.module)
        ) {
          return origin
        }
        // Generated part renderers have no editable file in the story.
        const [usage, ...callSites] = origin.callSites ?? []
        return usage && { ...usage, callSites }
      },
      changes,
    }
  }

  function enqueue<T>(apply: () => T | Promise<T>) {
    const result = pending.then(apply)
    pending = result.then(
      () => undefined,
      () => undefined
    )
    return result
  }

  function publish(next: typeof snapshot, direct?: StoryEdit["direct"]) {
    if (direct || next.revision === snapshot.revision) {
      carryInspections(snapshot, next, direct)
    }
    snapshot = next
    for (const listener of listeners) {
      listener()
    }
  }

  // Review uses the same admitted view and state that a commit publishes.
  async function prepare(
    nextSource: string,
    moduleSources: StoryModules,
    edit?: StoryEdit
  ) {
    const base = snapshot
    try {
      const nextView = compileStory(nextSource, moduleSources)
      const fresh = initialize(nextView.view)
      const revision = base.revision + 1
      let mergedView: Awaited<ReturnType<typeof evaluate>> | undefined
      if (edit && nextView.view.initialState && compiled.view.initialState) {
        try {
          const merged = admitGuestState(
            nextView.view.restoreState(mergeState(base.state, fresh))
          )
          if (JSON.stringify(merged) !== JSON.stringify(fresh)) {
            mergedView = await evaluate(
              nextSource,
              moduleSources,
              merged,
              nextView,
              revision
            )
          }
        } catch (error) {
          if (error instanceof InvalidClass) {
            throw error
          }
          // The merged state does not admit or render. Start fresh instead.
        }
      }
      const kept = mergedView !== undefined
      const next =
        mergedView ??
        (await evaluate(nextSource, moduleSources, fresh, nextView, revision))
      // Kept state is compared on screen, fresh state against default views.
      let baseline = kept ? base.tree : initialTree
      if (edit && baseline === undefined) {
        const { view } = compiled
        try {
          // A restored report may have saved filters. Compare the default views.
          baseline =
            view.initialState === undefined
              ? view.render(data)
              : view.render(data, initialize(view))
        } catch {
          // A saved view can work even if its default state no longer renders.
        }
      }
      const changes =
        edit && baseline !== undefined
          ? storyChanges(baseline, next.tree)
          : undefined
      const current = () => snapshot === base
      return {
        ok: true as const,
        frame: {
          tree: next.tree,
          components: next.components,
          css: next.css,
          fonts: next.fonts,
        },
        current,
        commit(): StoryResult {
          if (!current()) {
            return staleStorySource()
          }
          const { revisions, at } = base.history
          const history = trimHistory(
            [
              ...revisions.slice(0, at + 1),
              {
                ...revisionSources(nextSource, moduleSources),
                state: next.state,
                ...(edit?.assistant?.message !== undefined && {
                  message: edit.assistant.message,
                }),
              },
            ],
            at + 1
          )
          compiled = nextView
          initialTree = kept ? undefined : next.tree
          // The model saw the result only if it had seen what it replaced.
          if (edit?.assistant && !stale()) {
            seen = {
              source: next.source,
              moduleSources: next.moduleSources,
              full: !stale(true),
            }
          }
          publish({ ...next, changes, history }, edit?.direct)
          const elementFeedback = edit?.assistant?.elementFeedback
          return {
            ok: true,
            ...(kept && { kept }),
            ...(elementFeedback && { elementFeedback }),
          }
        },
      }
    } catch (error) {
      return { ok: false as const, error: describeError(error, base.metrics) }
    }
  }

  async function replace(nextSource: string, edit?: StoryEdit) {
    const prepared = await prepare(nextSource, snapshot.moduleSources, edit)
    return prepared.ok ? prepared.commit() : prepared
  }

  function prepareFile(
    source: string,
    module: string | undefined,
    edit: StoryEdit
  ) {
    return module === undefined
      ? prepare(source, snapshot.moduleSources, edit)
      : prepare(
          snapshot.source,
          Object.freeze({ ...snapshot.moduleSources, [module]: source }),
          edit
        )
  }

  // An assistant edit points an unknown name it introduced at the edit.
  async function prepareEdit(
    before: string,
    after: string,
    module: string | undefined,
    edit: StoryEdit
  ) {
    const prepared = await prepareFile(after, module, edit)
    return prepared.ok
      ? prepared
      : {
          ...prepared,
          error: {
            ...prepared.error,
            message: editErrorMessage(prepared.error, {
              module,
              before,
              after,
            }),
          },
        }
  }

  function stale(requireFull = false) {
    return (
      seen === undefined ||
      seen.source !== snapshot.source ||
      !sameModules(seen.moduleSources, snapshot.moduleSources) ||
      (requireFull && !seen.full)
    )
  }

  function readForModel(full = true) {
    seen = {
      source: snapshot.source,
      moduleSources: snapshot.moduleSources,
      full: full || !stale(true),
    }
    return snapshot
  }

  function prepareAssistant(change: StoryChange, message?: string) {
    const assistant = { message }
    if ("revision" in change) {
      return change.revision === snapshot.revision
        ? prepare(change.source, Object.freeze({ ...change.modules }), {
            assistant,
          })
        : staleStorySource()
    }
    if (stale("source" in change)) {
      return staleStorySource()
    }
    if ("source" in change) {
      return prepareFile(change.source, undefined, { assistant })
    }
    const { module } = change
    const source = sourceAt(snapshot, module)
    if (source === undefined) {
      return unknownStoryModule(snapshot, module!)
    }
    if ("element" in change) {
      try {
        const applied = applyElementEdit(
          source,
          change.element,
          fileElements(snapshot, module)
        )
        if (!applied.ok) {
          return storyFailure(applied.code, applied.message)
        }
        if (applied.edit.source === source) {
          return storyFailure(
            "EDIT_NOOP",
            "The JSX edit leaves the source unchanged."
          )
        }
        const { updated } = applied
        const elementFeedback = {
          lineDelta:
            sourceLines(applied.edit.source).length -
            sourceLines(source).length,
          ...(updated && { line: updated.line, endLine: updated.endLine }),
        }
        return prepareEdit(source, applied.edit.source, module, {
          assistant: { ...assistant, elementFeedback },
          direct: { module, edit: applied.edit },
        })
      } catch (error) {
        return {
          ok: false as const,
          error: describeError(error, snapshot.metrics),
        }
      }
    }
    const next = applySourceEdits(source, change.edits)
    return next.ok
      ? prepareEdit(source, next.source, module, { assistant })
      : storyFailure(next.code, next.message)
  }

  function applyAssistant(change: StoryChange, message?: string) {
    return enqueue(async () => {
      const prepared = await prepareAssistant(change, message)
      return prepared.ok ? prepared.commit() : prepared
    })
  }

  // Applies a revision through normal admission, with fresh state if its own
  // state no longer admits. Undo and redo pass over a revision whose source
  // no longer admits. A restore of one reports the error.
  function go(step: -1 | 1): Promise<StoryResult>
  function go(step: 0, target: number): Promise<StoryResult>
  function go(step: -1 | 0 | 1, target = 0) {
    return enqueue<StoryResult>(async () => {
      const { revisions, at } = snapshot.history
      let failure: StoryResult | undefined
      for (
        let index = step === 0 ? target : at + step, skipped = 0;
        index >= 0 && index < revisions.length;
        index += step, skipped++
      ) {
        const { source, modules = emptyModules } = revisions[index]
        const moduleSources = Object.isFrozen(modules)
          ? modules
          : Object.freeze({ ...modules })
        try {
          const nextView = compileStory(source, moduleSources)
          const revision = snapshot.revision + 1
          let next: Awaited<ReturnType<typeof evaluate>>
          try {
            const state = initialize(nextView.view, revisions[index].state)
            next = await evaluate(
              source,
              moduleSources,
              state,
              nextView,
              revision
            )
          } catch {
            next = await evaluate(
              source,
              moduleSources,
              initialize(nextView.view),
              nextView,
              revision
            )
          }
          compiled = nextView
          initialTree = undefined
          publish({
            ...next,
            changes: undefined,
            history: synced({ revisions, at: index }, next.state),
          })
          return skipped > 0 ? { ok: true, skipped } : { ok: true }
        } catch (error) {
          failure ??= {
            ok: false,
            error: describeError(error, snapshot.metrics),
          }
          if (step === 0) {
            break
          }
        }
      }
      return (
        failure ?? storyFailure("NO_REVISION", "There is no revision to apply.")
      )
    })
  }

  function write(nextSource: string) {
    return enqueue(() => replace(nextSource))
  }

  function writeFile(
    module: string | undefined,
    baseSource: string,
    nextSource: string
  ) {
    return enqueue<StoryResult | undefined>(async () => {
      const current = sourceAt(snapshot, module)
      if (
        current === undefined ||
        current !== baseSource ||
        nextSource === current
      ) {
        return
      }
      const prepared = await prepareFile(nextSource, module, {})
      return prepared.ok ? prepared.commit() : prepared
    })
  }

  // The editor holds source handles from this revision. A later source change
  // invalidates those handles, even if the same coordinates still exist.
  function editSource(
    revision: number,
    module: string | undefined,
    update: () => JsxEdit | undefined
  ) {
    return enqueue<StoryDirectResult | undefined>(async () => {
      const current = sourceAt(snapshot, module)
      if (snapshot.revision !== revision || current === undefined) {
        return
      }
      try {
        const edit = update()
        if (edit === undefined) {
          return storyFailure(
            "TEXT_NOT_LITERAL",
            "This text is not written literally in the source. Ask the assistant to change it."
          )
        }
        if (edit.source === current) {
          return
        }
        const prepared = await prepareFile(edit.source, module, {
          direct: { module, edit },
        })
        const result = prepared.ok ? prepared.commit() : prepared
        if (!result.ok) {
          return result
        }
        return { ...result, edit }
      } catch (error) {
        return { ok: false, error: describeError(error, snapshot.metrics) }
      }
    })
  }

  function dispatch(revision: number, action: Action) {
    return enqueue<StoryResult | undefined>(async () => {
      if (
        snapshot.revision !== revision ||
        compiled.view.reducer === undefined
      ) {
        return
      }
      try {
        const nextState = admitGuestState(
          compiled.view.reducer(snapshot.state, action)
        )
        publish({
          ...(await evaluate(
            snapshot.source,
            snapshot.moduleSources,
            nextState,
            compiled,
            revision,
            snapshot.changes
          )),
          history: synced(snapshot.history, nextState),
        })
        return { ok: true }
      } catch (error) {
        return { ok: false, error: describeError(error, snapshot.metrics) }
      }
    })
  }

  // Frames of a source that is still arriving. They never reach the snapshot.
  async function* preview(chunks: TsxChunkSource, signal: AbortSignal) {
    const modules = snapshot.moduleSources
    let source = ""
    async function* capture(activeSignal: AbortSignal) {
      for await (const chunk of typeof chunks === "function"
        ? chunks(activeSignal)
        : chunks) {
        source += chunk.slice(0, limits.maxSourceLength + 1 - source.length)
        yield chunk
      }
    }

    async function frame(tree: StoryTree, registry: ReactRegistry) {
      // A frame with a rejected class keeps the accepted CSS and requests no fonts.
      const styles = await admitStyles(tree).catch(() => ({
        css: snapshot.css,
        fonts: [],
      }))
      return { tree, components: registry, ...styles }
    }

    for await (const event of streamTsxView(capture, {
      catalog,
      modules,
      limits,
      jsxCallSites: true,
      data,
      pending: "Pending",
      signal,
    })) {
      let next: StoryFrame | undefined
      if (event.type === "frame" || event.type === "view") {
        next = await frame(event.tree, components)
      } else if (
        event.type === "error" &&
        event.error.code === "UNKNOWN_IMPORT" &&
        source.includes("@ts0/ui-sdk/guest")
      ) {
        // Guest part registration needs the complete source and its own registry.
        try {
          const compiled = compileStory(source, modules)
          const { view } = compiled
          const tree = view.initialState
            ? view.render(data, initialize(view))
            : view.render(data)
          next = await frame(tree, compiled.components)
        } catch {
          // Keep the last frame. The write reports admission errors.
        }
      }
      if (signal.aborted) {
        return
      }
      if (next) {
        yield next
      }
    }
  }

  return {
    read: () => snapshot,
    compileView({ source, modules = emptyModules }: StoryDraftFiles) {
      return { ...compileStory(source, modules), styles }
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    readForModel,
    markSelectionSeen(revision: number) {
      if (snapshot.revision === revision) {
        readForModel(false)
      }
    },
    stale,
    write,
    writeFile,
    editSource,
    editText(edit: TextEdit) {
      if (!edit.after || edit.after === edit.before) {
        return Promise.resolve(undefined)
      }
      return editSource(edit.revision, edit.module, () =>
        replaceText(snapshot, edit)
      )
    },
    writeFromAssistant(nextSource: string, message?: string) {
      return applyAssistant({ source: nextSource }, message)
    },
    edit(input: StoryMatchEdit, message?: string) {
      return applyAssistant(input, message)
    },
    editElement(element: ElementEdit, message?: string, module?: string) {
      return applyAssistant({ element, module }, message)
    },
    applyAssistant,
    propose(change: StoryChange, message?: string) {
      return enqueue<StoryProposal | StoryFailure>(async () => {
        const prepared = await prepareAssistant(change, message)
        if (!prepared.ok) {
          return prepared
        }
        return {
          ok: true,
          frame: prepared.frame,
          current: prepared.current,
          apply: () => enqueue(prepared.commit),
        }
      })
    },
    dispatch,
    undo: () => go(-1),
    redo: () => go(1),
    restore: (index: number) => go(0, index),
    preview,
    reset() {
      return enqueue(async () => {
        const result = await replace(seedSource)
        return result.ok ? result : replace(emptyStorySource)
      })
    },
  }
}

type Story = Awaited<ReturnType<typeof createStory>>
type StorySnapshot = ReturnType<Story["read"]>
type StoryTree = ReturnType<CompiledTsxView["render"]>
type StoryDirectResult =
  (Extract<StoryResult, { ok: true }> & { edit: JsxEdit }) | StoryFailure

export {
  createStory,
  data as storyData,
  emptyStorySource,
  errorText,
  maxHistoryBytes,
  maxRevisions,
  seedSource,
  sourceAt,
  staleStorySource,
  storyFailure,
  unknownStoryModule,
}
export type {
  Story,
  StoryChange,
  StoryError,
  StoryFrame,
  StoryDirectResult,
  StoryFiles,
  StoryProposal,
  StoryResult,
  StorySnapshot,
  StoryTree,
}
