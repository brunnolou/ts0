import { observeReply, taskTurn } from "./boundary.js"
import type { TaskSignal } from "./task-types.js"

class ActivationStop extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly reason?: unknown
  ) {
    super(message)
  }
}

function assertRunning(signal: TaskSignal | undefined): void {
  if (signal?.aborted) {
    throw new ActivationStop(
      "TASK_ABORTED",
      "Task activation aborted.",
      signal.reason
    )
  }
}

function effectFailure(reason: unknown): ActivationStop {
  return new ActivationStop(
    "TASK_EFFECT_FAILED",
    "A host effect failed.",
    reason
  )
}

/** Claims the first settlement and drops the callback and signal immediately. */
function settle<T, U>(
  signal: TaskSignal | undefined,
  produce: () => T | Promise<T>,
  accept: (value: T) => U,
  producerError: (reason: unknown) => unknown = (reason) => reason
): Promise<{ value: U }> {
  return new Promise((resolve, reject) => {
    let receive: typeof accept | undefined = accept
    let waitingSignal = signal
    const take = () => {
      const current = receive
      receive = undefined
      waitingSignal?.removeEventListener("abort", abort)
      waitingSignal = undefined
      return current
    }
    const fail = (error: unknown) => {
      if (take()) {
        reject(error)
      }
    }
    const abort = () =>
      fail(
        new ActivationStop(
          "TASK_ABORTED",
          "Task activation aborted.",
          waitingSignal?.reason
        )
      )
    if (signal?.aborted) {
      abort()
      return
    }
    signal?.addEventListener("abort", abort, { once: true })
    let response: T | Promise<T>
    try {
      response = produce()
    } catch (error) {
      fail(producerError(error))
      return
    }
    try {
      observeReply(
        response,
        (raw) => {
          const callback = take()
          if (callback) {
            try {
              resolve({ value: callback(raw) })
            } catch (error) {
              reject(error)
            }
          }
        },
        (error) => fail(producerError(error))
      )
    } catch (error) {
      fail(error)
    }
  })
}

export { ActivationStop, assertRunning, effectFailure, settle, taskTurn }
