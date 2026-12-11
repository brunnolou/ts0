import { Ts0Error } from "./errors.js"
import type { BoundStmt } from "./ast.js"
import { vmTruthy, type VMValue } from "./value.js"
import {
  bindFnFrame,
  bindParam,
  BREAK,
  createCtx,
  enterFunction,
  evalExpr,
  execStmt,
  execStmts,
  fnAt,
  forOfItems,
  loopTest,
  nextIteration,
  NORMAL,
  normalizeNativeError,
  RETURN,
  switchStart,
  withEvalArgs,
  writeSlot,
  type Ctx,
  type Frame,
  type Signal,
  type TaskExecutor,
  type TaskRequest,
} from "./vm.js"

function* execAwait(
  ctx: Ctx,
  stmt: Extract<
    BoundStmt,
    { kind: "bindParam" | "assignSlot" | "expr" | "return" }
  >,
  frame: Frame
): Generator<TaskRequest, Signal, VMValue> {
  const call = stmt.kind === "bindParam" ? stmt.init : stmt.value
  if (call?.kind !== "callImport") {
    throw new Ts0Error("INTERNAL_ERROR", "Invalid bound effect call.")
  }
  const { budget, source } = ctx
  budget.chargeFuel(1, source, call.offset)
  const args = withEvalArgs(ctx, call.args, frame, call.offset, (args) => args)
  // Keep the argument reservation until the continuation consumes the reply.
  budget.chargeMemory(args.length, source, call.offset)
  let value: VMValue
  try {
    budget.chargeFuel(1, source, call.offset)
    value = yield { importIndex: call.importIndex, args, offset: call.offset }
  } finally {
    budget.releaseMemory(args.length)
  }

  switch (stmt.kind) {
    case "bindParam":
      bindParam(ctx, stmt.param, value, frame)
      break
    case "assignSlot":
      writeSlot(ctx, frame, stmt.slot, value, stmt.offset)
      break
    case "return":
      frame.ret = value
      return RETURN
    case "expr":
      break
  }
  return NORMAL
}

function* execTaskStmts(
  ctx: Ctx,
  stmts: readonly BoundStmt[],
  frame: Frame
): Generator<TaskRequest, Signal, VMValue> {
  const { budget, source } = ctx
  for (const stmt of stmts) {
    let signal: Signal = NORMAL
    switch (stmt.kind) {
      case "if": {
        budget.chargeFuel(1, source, stmt.offset)
        const branch = vmTruthy(evalExpr(ctx, stmt.test, frame))
          ? stmt.then
          : stmt.else
        if (branch !== undefined) {
          signal = yield* execTaskStmts(ctx, branch, frame)
        }
        break
      }
      case "switch": {
        budget.chargeFuel(1, source, stmt.offset)
        const { cases } = stmt
        for (let i = switchStart(ctx, stmt, frame); i < cases.length; i++) {
          signal = yield* execTaskStmts(ctx, cases[i]!.body, frame)
          if (signal === BREAK) {
            signal = NORMAL
            break
          }
          if (signal !== NORMAL) {
            break
          }
        }
        break
      }
      case "forOf": {
        budget.chargeFuel(1, source, stmt.offset)
        const items = forOfItems(ctx, stmt, frame)
        for (let i = 0; i < items.length; i++) {
          budget.chargeFuel(1, source, stmt.offset)
          bindParam(ctx, stmt.param, items[i], frame)
          const itemSignal = yield* execTaskStmts(ctx, stmt.body, frame)
          if (itemSignal === BREAK) {
            break
          }
          if (itemSignal === RETURN) {
            return RETURN
          }
        }
        break
      }
      case "loop":
        budget.chargeFuel(1, source, stmt.offset)
        nextIteration(ctx, stmt, frame)
        while (loopTest(ctx, stmt, frame)) {
          const bodySignal = yield* execTaskStmts(ctx, stmt.body, frame)
          if (bodySignal === BREAK) {
            break
          }
          if (bodySignal === RETURN) {
            return RETURN
          }
          nextIteration(ctx, stmt, frame)
          execStmts(ctx, stmt.update, frame)
        }
        break
      case "break":
      case "continue":
        signal = execStmt(ctx, stmt, frame)
        break
      case "bindParam":
      case "assignSlot":
      case "return":
      case "expr":
        if (stmt.awaitCall) {
          budget.chargeFuel(1, source, stmt.offset)
          signal = yield* execAwait(ctx, stmt, frame)
        } else {
          signal = execStmt(ctx, stmt, frame)
        }
        break
      default: {
        const exhaustive: never = stmt
        return exhaustive
      }
    }
    if (signal !== NORMAL) {
      return signal
    }
  }
  return NORMAL
}

/** Suspends only the task's statement stack. Nested guest calls stay synchronous. */
const startTask: TaskExecutor = function* (
  source,
  mod,
  constValues,
  fnId,
  args,
  hostCall,
  budget
) {
  const ctx = createCtx(
    source,
    mod,
    (slot) => constValues[slot],
    hostCall,
    budget,
    true
  )
  const fn = fnAt(ctx, fnId, 0)
  try {
    budget.chargeFuel(1, source, fn.offset)
    const height = enterFunction(ctx, fn)
    try {
      const frame = bindFnFrame(ctx, fn, args, [])
      const signal = yield* execTaskStmts(ctx, fn.body, frame)
      return signal === RETURN ? frame.ret : undefined
    } finally {
      budget.leaveStack(height)
    }
  } catch (error) {
    throw normalizeNativeError(error, source, fn.offset)
  }
}

export { startTask }
