import {
  compiledProgram,
  drive,
  metrics,
  SUSPENDED,
  type AsyncProgram,
  type Compiled,
  type RecordEffect,
  type TaskMetrics,
} from "./async-program.js"
import { marshalCallArgs, readOptions } from "./boundary.js"
import { taskIO, utf8Size } from "./journal-io.js"
import { createBudget } from "./budget.js"
import { computeSpan, Ts0Error, type Arg, type SourceSpan } from "./errors.js"
import { ActivationStop, settle, taskTurn } from "./task-driver.js"
import {
  decodeValue,
  encodeValue,
  encodeValues,
  ENGINE,
  FORMAT,
  frozen,
  journalLimit,
  limitReceipt,
  MAX_BYTES,
  readHistory,
  recordBytes,
  terminalReserve,
  type Definition,
  type Manifest,
  type JournalRecord,
  type Terminal,
} from "./task-journal.js"
import {
  DurableError,
  type RunIdentity,
  type TaskSignal,
} from "./task-types.js"

type RunOptions = RunIdentity & {
  readonly journal: string
  readonly append: Append
  readonly signal?: TaskSignal
}
type TaskFailure = {
  readonly code: string
  readonly message: string
  readonly span?: SourceSpan
}
type Outcome =
  | {
      readonly status: "done"
      readonly value: Arg
      readonly metrics: TaskMetrics
    }
  | {
      readonly status: "suspended"
      readonly key: string
      readonly metrics: TaskMetrics
    }
  | {
      readonly status: "failed"
      readonly error: TaskFailure
      readonly terminal: boolean
      readonly metrics: TaskMetrics
      readonly cause?: unknown
    }

function definition(
  state: Compiled,
  { runId, scope }: RunIdentity
): Definition {
  if (
    typeof runId !== "string" ||
    runId.length === 0 ||
    runId.length > 256 ||
    typeof scope !== "string" ||
    scope.length === 0 ||
    scope.length > 256
  ) {
    throw new DurableError(
      "TASK_INPUT",
      "Provide a globally unique run ID and host policy scope."
    )
  }
  const {
    source,
    settings: { limits, jsx, maxEffects, effects },
  } = state
  const grants = [...effects.allowed]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([module, names]) => [module, [...names].sort()] as const)
  return {
    0: FORMAT,
    1: ENGINE,
    2: source,
    5: grants,
    6: jsx,
    7: [limits.maxSourceLength, limits.maxFuel, limits.maxMemory, maxEffects],
    8: runId,
    9: scope,
  }
}

function requireProgram(program: AsyncProgram): Compiled {
  const state = compiledProgram(program)
  if (!state) {
    throw new DurableError(
      "TASK_INPUT",
      "Compile the program with compileAsync before running it durably."
    )
  }
  return state
}

/** Persist this initial journal before starting an activation. */
function createRun(
  program: AsyncProgram,
  exportName: string,
  args: readonly Arg[],
  raw: RunIdentity
): string {
  const state = requireProgram(program)
  return taskTurn(() => {
    const identity = readOptions(raw, ["runId", "scope"])
    if (!state.exports.has(exportName)) {
      throw new Ts0Error(
        "MISSING_EXPORT",
        "Export an async task: export async function name(...) { ... }."
      )
    }
    const pinned = definition(state, identity)
    const input = encodeValues(
      marshalCallArgs(args, createBudget(state.settings.limits))
    )
    const manifest: Manifest = [
      pinned[0],
      pinned[1],
      pinned[2],
      exportName,
      input,
      pinned[5],
      pinned[6],
      pinned[7],
      pinned[8],
      pinned[9],
    ]
    const journal = JSON.stringify([manifest])
    if (utf8Size(journal) > MAX_BYTES - terminalReserve()) {
      journalLimit()
    }
    return journal
  })
}

function receipt(entry: Terminal): Outcome {
  if (entry[0] === "done") {
    return {
      status: "done",
      value: decodeValue(entry[1]) as Arg,
      metrics: metrics(entry[2]),
    }
  }
  const [, code, message, line, column, counts] = entry
  const span = line === null || column === null ? undefined : { line, column }
  return {
    status: "failed",
    terminal: true,
    error: { code, message, span },
    metrics: metrics(counts),
  }
}

function freezeResult(data: Arg): Arg {
  if (data !== null && typeof data === "object") {
    for (const child of Object.values(data)) {
      freezeResult(child)
    }
    Object.freeze(data)
  }
  return data
}

type Append = (write: {
  readonly runId: string
  readonly expectedPosition: number
  readonly record: JournalRecord
}) => Promise<boolean>

async function persist(
  append: Append,
  runId: string,
  index: number,
  record: JournalRecord,
  signal: TaskSignal | undefined
): Promise<void> {
  let committed: boolean
  try {
    const result = await settle(
      signal,
      () => append({ runId, expectedPosition: index, record }),
      (value) => value
    )
    committed = result.value
  } catch (error) {
    if (error instanceof ActivationStop) {
      throw error
    }
    throw new ActivationStop(
      "TASK_STORAGE",
      "Journal acknowledgement failed. Reload authoritative history.",
      error
    )
  }
  if (committed !== true) {
    throw new ActivationStop(
      "TASK_APPEND_REFUSED",
      "Journal append refused. Reload authoritative history."
    )
  }
}

function failure(error: unknown) {
  if (error instanceof Ts0Error) {
    return { code: error.code, message: error.message, span: error.span }
  }
  if (error instanceof ActivationStop || error instanceof DurableError) {
    return { code: error.code, message: error.message, span: undefined }
  }
  return {
    code: "INTERNAL_ERROR",
    message: "Task evaluation failed.",
    span: undefined,
  }
}

async function runDurable(
  program: AsyncProgram,
  raw: RunOptions
): Promise<Outcome> {
  const state = requireProgram(program)
  const {
    source,
    bound,
    settings: { limits, maxEffects },
  } = state
  const budget = createBudget(limits)
  const { options, io, history, id, args } = taskTurn(() => {
    const options = readOptions(raw, [
      "runId",
      "scope",
      "journal",
      "append",
      "signal",
    ])
    const io = taskIO(options.append, options.signal)
    const history = readHistory(
      options.journal,
      definition(state, options),
      maxEffects
    )
    const id = state.exports.get(history.exportName)
    if (id === undefined) {
      throw new DurableError(
        "JOURNAL_EXPORT",
        "The manifest names an unavailable task export."
      )
    }
    try {
      const args = marshalCallArgs(history.args as Arg[], budget)
      return { options, io, history, id, args }
    } catch {
      throw new DurableError(
        "JOURNAL_INPUT",
        "The manifest contains invalid task arguments."
      )
    }
  })

  if (history.terminal) {
    const result = receipt(history.terminal)
    if (result.status === "done") {
      freezeResult(result.value)
    }
    return result
  }
  const { runId } = options
  const { signal, append } = io
  let remaining = MAX_BYTES - history.bytes
  const reserve = terminalReserve()
  const recordEffect: RecordEffect = (request, index, accept, invoke) => {
    const { module, name } = bound.imports[request.importIndex]!
    const prior = history.replies[index]
    const available = remaining - reserve
    const call = [
      "effect",
      module,
      name,
      request.offset,
      encodeValues(request.args, prior ? MAX_BYTES : available),
    ] as const
    if (prior) {
      if (
        prior[1] !== module ||
        prior[2] !== name ||
        prior[3] !== request.offset
      ) {
        throw new DurableError(
          "JOURNAL_IMPORT",
          "Recorded effect name or site differs."
        )
      }
      if (JSON.stringify(prior[4]) !== JSON.stringify(call[4])) {
        throw new DurableError(
          "JOURNAL_ARGUMENTS",
          "Recorded effect arguments differ."
        )
      }
      return { value: accept(decodeValue(prior[5])) }
    }

    const requestBytes = recordBytes(call)
    if (requestBytes + 2 > available) {
      journalLimit()
    }
    return invoke().then(async (settled) => {
      if (settled.value !== SUSPENDED) {
        const entry = frozen([
          ...call,
          encodeValue(settled.value, available - requestBytes - 1),
        ] as const)
        const cost = recordBytes(entry)
        if (cost > available) {
          journalLimit()
        }
        await persist(append, runId, index, entry, signal)
        remaining -= cost
      }
      return settled
    })
  }
  const result = await drive(
    state,
    history.exportName,
    id,
    args,
    budget,
    signal,
    options.signal,
    runId,
    recordEffect
  )
  const { counts } = result
  const index = counts[2]
  const stopped = (
    error: unknown,
    info: TaskFailure = failure(error)
  ): Outcome => ({
    status: "failed",
    terminal: false,
    error: info,
    cause: error instanceof ActivationStop ? error.reason : error,
    metrics: metrics(counts),
  })

  if (result.status === "suspended") {
    return { status: "suspended", key: result.key, metrics: metrics(counts) }
  }
  if (result.status === "failed") {
    if (result.error instanceof ActivationStop) {
      return stopped(result.error)
    }
    if (
      result.error instanceof DurableError &&
      result.error.code.startsWith("JOURNAL_") &&
      result.error.code !== "JOURNAL_LIMIT"
    ) {
      throw result.error
    }
  }
  if (index < history.replies.length) {
    throw new DurableError(
      "JOURNAL_TRAILING",
      result.status === "done"
        ? "Journal has replies after the task ended."
        : "Task failed before consuming its recorded replies."
    )
  }

  let terminal: Terminal
  let cause: unknown
  try {
    if (result.status === "failed") {
      throw result.error
    }
    terminal = ["done", encodeValue(result.vmValue, remaining), counts]
    if (recordBytes(terminal) > remaining) {
      journalLimit()
    }
  } catch (error) {
    const info = failure(error)
    const span =
      info.span ??
      (result.status === "failed" && result.offset !== undefined
        ? computeSpan(source, result.offset)
        : undefined)
    cause = error
    terminal = [
      "failed",
      info.code,
      info.message,
      span?.line ?? null,
      span?.column ?? null,
      counts,
    ]
    if (info.code === "JOURNAL_LIMIT" || recordBytes(terminal) > remaining) {
      terminal = limitReceipt(counts)
    }
  }

  try {
    await persist(append, runId, index, frozen(terminal), signal)
  } catch (error) {
    // A storage failure can leave a completed guest turn uncommitted.
    // An abort that arrives after a guest error keeps the first error.
    if (
      terminal[0] === "failed" &&
      error instanceof ActivationStop &&
      error.code === "TASK_ABORTED"
    ) {
      const result = receipt(terminal)
      if (result.status === "failed") {
        return stopped(cause, result.error)
      }
    }
    return stopped(error)
  }
  if (terminal[0] === "done" && result.status === "done") {
    return { status: "done", value: result.value, metrics: metrics(counts) }
  }
  return { ...receipt(terminal), cause } as Outcome
}

export { createRun, runDurable, DurableError }
export type { Append, Outcome, RunOptions, TaskFailure }
export type { DurableEffectContext, RunIdentity } from "./task-types.js"
