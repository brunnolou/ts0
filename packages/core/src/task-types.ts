import type { Arg, Data, Limits } from "./errors.js"

/** The AbortSignal subset used by the host adapter. */
type TaskSignal = {
  readonly aborted: boolean
  readonly reason: unknown
  addEventListener(
    type: "abort",
    listener: () => void,
    options: { once: true }
  ): void
  removeEventListener(type: "abort", listener: () => void): void
}

const pendingBrand = Symbol("durable task pending")
const pending = Object.freeze({ [pendingBrand]: true as const })

type MemoryEffectContext = {
  readonly index: number
  readonly signal?: TaskSignal
}

type DurableEffectContext = MemoryEffectContext & {
  readonly runId: string
  readonly key: string
  readonly pending: typeof pending
}

type EffectContext = MemoryEffectContext | DurableEffectContext
type EffectReply = Data | void | typeof pending
type Effect = (
  context: EffectContext,
  ...args: readonly Arg[]
) => EffectReply | Promise<EffectReply>
type TaskLimits = Limits & { readonly maxEffects?: number }
type AsyncCompileOptions = {
  readonly effects?: Readonly<Record<string, Readonly<Record<string, Effect>>>>
  readonly jsx?: boolean
  readonly limits?: TaskLimits
}
type Metrics = readonly [fuel: number, peak: number, calls: number]
type RunIdentity = { readonly runId: string; readonly scope: string }

class DurableError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
    this.name = "DurableError"
  }
}

export { DurableError, pending }
export type {
  AsyncCompileOptions,
  DurableEffectContext,
  Effect,
  EffectContext,
  MemoryEffectContext,
  Metrics,
  RunIdentity,
  TaskSignal,
}
