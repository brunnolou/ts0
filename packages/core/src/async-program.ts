import {
  createTaskAdapter,
  marshalCallArgs,
  marshalResult,
  readOptions,
  readTaskCompile,
  taskSignal,
} from "./boundary.js"
import { createBudget, type Budget } from "./budget.js"
import { computeSpan, Ts0Error, type Arg } from "./errors.js"
import {
  ActivationStop,
  assertRunning,
  effectFailure,
  settle,
  taskTurn,
} from "./task-driver.js"
import type { TaskRequest } from "./vm.js"
import { bindTask } from "./task-front.js"
import {
  pending,
  type EffectContext,
  type AsyncCompileOptions,
  type TaskSignal,
  type Metrics,
} from "./task-types.js"
import type { VMValue } from "./value.js"
import { startTask } from "./vm-task.js"

type CallOptions = { readonly signal?: TaskSignal }
type AsyncCallResult = { readonly value: Arg; readonly metrics: TaskMetrics }
type AsyncProgram = {
  call(
    exportName: string,
    args?: readonly Arg[],
    options?: CallOptions
  ): Promise<Arg>
  callWithMetrics(
    exportName: string,
    args?: readonly Arg[],
    options?: CallOptions
  ): Promise<AsyncCallResult>
  readonly exports: readonly string[]
}
type TaskMetrics = {
  readonly fuelUsed: number
  readonly peakMemory: number
  readonly committedEffects: number
}
type Compiled = ReturnType<typeof prepare>
const programs = new WeakMap<AsyncProgram, Compiled>()

function prepare(source: string, options?: AsyncCompileOptions) {
  const settings = readTaskCompile(source, options)
  const { limits, jsx, effects } = settings
  const { bound, exports } = bindTask(source, limits, jsx, effects.allowed)
  const adapter = createTaskAdapter(source, bound, limits, effects)
  return { source, settings, bound, exports, adapter }
}

function compileAsync(
  source: string,
  options?: AsyncCompileOptions
): AsyncProgram {
  const state = taskTurn(() => prepare(source, options))
  const program: AsyncProgram = Object.freeze({
    async call(
      exportName: string,
      args?: readonly Arg[],
      options?: CallOptions
    ) {
      return (await callInMemory(state, exportName, args, options)).value
    },
    async callWithMetrics(
      exportName: string,
      args?: readonly Arg[],
      options?: CallOptions
    ) {
      const { value, counts } = await callInMemory(
        state,
        exportName,
        args,
        options
      )
      return { value, metrics: Object.freeze(metrics(counts)) }
    },
    exports: Object.freeze([...state.exports.keys()]),
  })
  programs.set(program, state)
  return program
}

function metrics(values: Metrics): TaskMetrics {
  return {
    fuelUsed: values[0],
    peakMemory: values[1],
    committedEffects: values[2],
  }
}

const SUSPENDED = Symbol("durable task suspended")
type EffectSettlement = { value: VMValue | typeof SUSPENDED }
type RecordEffect = (
  request: TaskRequest,
  index: number,
  accept: (value: unknown) => VMValue,
  invoke: () => Promise<EffectSettlement>
) => EffectSettlement | Promise<EffectSettlement>

async function drive(
  { source, bound, adapter, settings: { maxEffects } }: Compiled,
  exportName: string,
  id: number,
  args: readonly VMValue[],
  budget: Budget,
  signal: TaskSignal | undefined,
  hostSignal: TaskSignal | undefined,
  runId?: string,
  recordEffect?: RecordEffect
) {
  let index = 0
  let offset: number | undefined
  const counts = (): Metrics => [budget.fuelUsed, budget.peakMemory, index]
  const continuation = startTask(
    source,
    bound,
    adapter.constValues,
    id,
    args,
    () => {
      throw new Ts0Error("INTERNAL_ERROR", "A task effect must be awaited.")
    },
    budget
  )

  try {
    let reply: VMValue = undefined
    for (;;) {
      assertRunning(signal)
      const step = taskTurn(() => continuation.next(reply))
      if (step.done) {
        const value = taskTurn(() =>
          marshalResult(step.value, budget, exportName)
        )
        return {
          status: "done",
          value,
          vmValue: step.value,
          counts: counts(),
        } as const
      }

      const request = step.value
      offset = request.offset
      if (index >= maxEffects) {
        throw new Ts0Error(
          "EFFECT_LIMIT",
          "Effect limit exceeded.",
          computeSpan(source, request.offset)
        )
      }
      const effect = taskTurn(() =>
        adapter.prepare(
          request.importIndex,
          request.args,
          budget,
          request.offset
        )
      )
      const accept = (value: unknown) => taskTurn(() => effect.accept(value))
      const key = runId === undefined ? undefined : `${runId}:${index}`
      const invoke = () => {
        const context: EffectContext = Object.freeze(
          runId === undefined
            ? { index, signal: hostSignal }
            : { runId, index, key: key!, signal: hostSignal, pending }
        )
        return settle(
          signal,
          () => effect.invoke(context),
          (value): VMValue | typeof SUSPENDED =>
            value === pending && runId !== undefined
              ? SUSPENDED
              : accept(value),
          effectFailure
        )
      }
      const settlement = recordEffect
        ? recordEffect(request, index, accept, invoke)
        : invoke()
      const { value } =
        settlement instanceof Promise ? await settlement : settlement
      if (value === SUSPENDED) {
        if (key === undefined) {
          throw new Ts0Error(
            "INTERNAL_ERROR",
            "Only a durable task can suspend."
          )
        }
        return {
          status: "suspended",
          key,
          counts: counts(),
        } as const
      }
      reply = value
      index++
      offset = undefined
    }
  } catch (error) {
    return { status: "failed", error, offset, counts: counts() } as const
  } finally {
    continuation.return(undefined)
  }
}

async function callInMemory(
  state: Compiled,
  exportName: string,
  input: readonly Arg[] | undefined,
  raw: CallOptions | undefined
) {
  try {
    const budget = createBudget(state.settings.limits)
    const { id, args, signal, hostSignal } = taskTurn(() => {
      const hostSignal =
        raw === undefined ? undefined : readOptions(raw, ["signal"]).signal
      const signal = taskSignal(hostSignal)
      assertRunning(signal)
      const id = state.exports.get(exportName)
      if (id === undefined) {
        throw new Ts0Error(
          "MISSING_EXPORT",
          "Export an async task: export async function name(...) { ... }."
        )
      }
      return { id, args: marshalCallArgs(input, budget), signal, hostSignal }
    })
    const result = await drive(
      state,
      exportName,
      id,
      args,
      budget,
      signal,
      hostSignal
    )
    if (result.status === "failed") {
      throw result.error
    }
    if (result.status === "suspended") {
      throw new Ts0Error("INTERNAL_ERROR", "Only a durable task can suspend.")
    }
    return result
  } catch (error) {
    throw error instanceof ActivationStop ? error.reason : error
  }
}

function compiledProgram(program: AsyncProgram): Compiled | undefined {
  return programs.get(program)
}

export { compileAsync, compiledProgram, drive, metrics, SUSPENDED }
export type {
  AsyncCallResult,
  AsyncProgram,
  CallOptions,
  Compiled,
  RecordEffect,
  TaskMetrics,
}
