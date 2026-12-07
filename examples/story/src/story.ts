import type { CallMetrics, Data } from "@ts0/core"
import { compileTsxView, formatRenderError, streamTsxView } from "@ts0/react"
import type { Action, TsxChunkSource, ValidatedTreeNode } from "@ts0/react"
import { catalog } from "./catalog"
import { datasets } from "./datasets"
import { createGuestCss, InvalidClass } from "./guest-css"
import seedSource from "./seed-story.tsx?raw"
import { storyChanges } from "./story-changes"
import { replaceText } from "./text-edit"
import type { TextEdit } from "./text-edit"

type StoryState = Readonly<Record<string, Data>>
type StoryError = {
  code: string
  message: string
  line: number | null
  column: number | null
}
// `kept` reports state carried across an edit. `skipped` counts revisions that
// no longer admit and were passed over by undo or redo.
type StoryFailure = { ok: false; error: StoryError }
type StoryResult = { ok: true; kept?: true; skipped?: number } | StoryFailure
type StoryChange = { source: string } | { find: string; replace: string }
type StoryFrame = { readonly tree: StoryTree; readonly css: string }
type StoryProposal = {
  ok: true
  frame: StoryFrame
  current: () => boolean
  apply: () => Promise<StoryResult>
}
type StoryEdit = { assistant?: { message?: string } }
// A revision's state is admitted again whenever the revision is applied.
type Revision = {
  readonly source: string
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

function revisionBytes({ source, state }: Revision) {
  return (
    encoder.encode(source).byteLength +
    encoder.encode(JSON.stringify(state)).byteLength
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

function compileStory(source: string) {
  return compileTsxView(source, { catalog })
}

function hasActions(tree: ValidatedTreeNode): boolean {
  return (
    tree !== null &&
    typeof tree !== "string" &&
    (tree.actions !== undefined || tree.children.some(hasActions))
  )
}

function initialize(
  view: ReturnType<typeof compileStory>,
  savedState?: unknown
): StoryState {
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
  }
}

function errorText({ code, message, line, column }: StoryError) {
  return line === null
    ? `${code} · ${message}`
    : `${code} · ${line}:${column} · ${message}`
}

function storyFailure(code: string, message: string): StoryFailure {
  return { ok: false, error: { code, message, line: null, column: null } }
}

function staleStorySource() {
  return storyFailure(
    "STALE_SOURCE",
    "This change is based on an older version of the story. Call read_story and adapt the requested change to the current source, preserving newer edits."
  )
}

async function createStory(
  source = seedSource,
  savedState?: unknown,
  saved?: SavedHistory
) {
  let view = compileStory(source)
  const state = initialize(view, savedState)
  const validateClasses = await createGuestCss()
  let snapshot = {
    ...(await evaluate(source, state, view, 0)),
    history: synced(saved ?? { revisions: [{ source, state }], at: 0 }, state),
  }
  let initialTree = savedState === undefined ? snapshot.tree : undefined
  // The source the model last read or wrote. Another change makes it stale.
  let seen = saved?.stale ? undefined : source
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

  async function evaluate(
    source: string,
    state: StoryState,
    view: ReturnType<typeof compileStory>,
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
    const css = await validateClasses(tree)
    return {
      source,
      state,
      tree,
      css,
      renderMs,
      metrics,
      revision,
      sourceOf: view.sourceOf,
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

  function publish(next: typeof snapshot) {
    snapshot = next
    for (const listener of listeners) {
      listener()
    }
  }

  // Review uses the same admitted view and state that a commit publishes.
  async function prepare(nextSource: string, edit?: StoryEdit) {
    const base = snapshot
    try {
      const nextView = compileStory(nextSource)
      const fresh = initialize(nextView)
      const revision = base.revision + 1
      let mergedView: Awaited<ReturnType<typeof evaluate>> | undefined
      if (edit && nextView.initialState && view.initialState) {
        try {
          const merged = admitGuestState(
            nextView.restoreState(mergeState(base.state, fresh))
          )
          if (JSON.stringify(merged) !== JSON.stringify(fresh)) {
            mergedView = await evaluate(nextSource, merged, nextView, revision)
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
        mergedView ?? (await evaluate(nextSource, fresh, nextView, revision))
      // Kept state is compared on screen, fresh state against default views.
      let baseline = kept ? base.tree : initialTree
      if (edit && baseline === undefined) {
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
        frame: { tree: next.tree, css: next.css },
        current,
        commit(): StoryResult {
          if (!current()) {
            return staleStorySource()
          }
          const { revisions, at } = base.history
          const history = trimHistory(
            [
              ...revisions.slice(0, at + 1),
              { source: nextSource, state: next.state, ...edit?.assistant },
            ],
            at + 1
          )
          view = nextView
          initialTree = kept ? undefined : next.tree
          if (edit?.assistant) {
            seen = nextSource
          }
          publish({ ...next, changes, history })
          return kept ? { ok: true, kept } : { ok: true }
        },
      }
    } catch (error) {
      return { ok: false as const, error: describeError(error, base.metrics) }
    }
  }

  async function replace(nextSource: string, edit?: StoryEdit) {
    const prepared = await prepare(nextSource, edit)
    return prepared.ok ? prepared.commit() : prepared
  }

  function prepareAssistant(change: StoryChange, message?: string) {
    const { source } = snapshot
    if (seen !== source) {
      return staleStorySource()
    }
    const edit = { assistant: { message } }
    if ("source" in change) {
      return prepare(change.source, edit)
    }
    const { find, replace } = change
    const index = source.indexOf(find)
    if (!find || index < 0 || source.indexOf(find, index + 1) >= 0) {
      return storyFailure(
        "EDIT_MATCH",
        "Find must match one exact, nonempty span in the current source."
      )
    }
    return prepare(
      source.slice(0, index) + replace + source.slice(index + find.length),
      edit
    )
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
        const { source } = revisions[index]
        try {
          const nextView = compileStory(source)
          const revision = snapshot.revision + 1
          let next: Awaited<ReturnType<typeof evaluate>>
          try {
            const state = initialize(nextView, revisions[index].state)
            next = await evaluate(source, state, nextView, revision)
          } catch {
            next = await evaluate(
              source,
              initialize(nextView),
              nextView,
              revision
            )
          }
          view = nextView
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

  function dispatch(revision: number, action: Action) {
    return enqueue<StoryResult | undefined>(async () => {
      if (snapshot.revision !== revision || view.reducer === undefined) {
        return
      }
      try {
        const nextState = admitGuestState(view.reducer(snapshot.state, action))
        publish({
          ...(await evaluate(
            snapshot.source,
            nextState,
            view,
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
    for await (const event of streamTsxView(chunks, {
      catalog,
      data,
      pending: "Pending",
      signal,
    })) {
      if (event.type === "frame" || event.type === "view") {
        // A frame with a rejected class keeps the accepted styles.
        const css = await validateClasses(event.tree).catch(() => snapshot.css)
        if (signal.aborted) {
          return
        }
        yield { tree: event.tree, css }
      }
    }
  }

  return {
    read: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    // Read the source for the model, which makes it current again.
    readForModel() {
      seen = snapshot.source
      return snapshot
    },
    // Whether the source changed since the model last read or wrote it.
    stale: () => seen !== snapshot.source,
    write,
    editText(edit: TextEdit) {
      return enqueue(() => {
        const { revision, before, after } = edit
        if (revision !== snapshot.revision || !after || after === before) {
          return
        }
        let source: string | undefined
        try {
          source = replaceText(snapshot.source, edit)
        } catch (error) {
          // A pasted text can push the source past its limit.
          return { ok: false, error: describeError(error, snapshot.metrics) }
        }
        return source === undefined
          ? storyFailure(
              "TEXT_NOT_LITERAL",
              "This text is not written literally in the source. Ask the assistant to change it."
            )
          : replace(source, {})
      })
    },
    writeFromAssistant(nextSource: string, message?: string) {
      return applyAssistant({ source: nextSource }, message)
    },
    edit(find: string, replace: string, message?: string) {
      return applyAssistant({ find, replace }, message)
    },
    propose(change: StoryChange, message: string) {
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
type StoryTree = ReturnType<ReturnType<typeof compileStory>["render"]>

export {
  createStory,
  emptyStorySource,
  errorText,
  maxHistoryBytes,
  maxRevisions,
  seedSource,
  staleStorySource,
  storyFailure,
}
export type {
  Story,
  StoryChange,
  StoryError,
  StoryFrame,
  StoryProposal,
  StoryResult,
  StorySnapshot,
  StoryTree,
}
