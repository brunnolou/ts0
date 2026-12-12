import {
  escapeErrorIdent,
  type DiagnosticSource,
  type JsxCall,
  makeError,
  MAX_SLOTS,
  Ts0Error,
} from "./errors.js"
import type {
  BoundChainLink,
  BoundExpr,
  BoundFn,
  BoundModule,
  BoundParam,
  BoundStmt,
} from "./ast.js"
import type { Budget } from "./budget.js"
import {
  callBuiltin,
  callMethod,
  hasBuiltin,
  hasMethod,
  methodHint,
  type InvokeFn,
} from "./intrinsics.js"
import {
  addRecordEntry,
  createRecordBuilder,
  describe,
  finalizeRecord,
  forEachOwnEntry,
  isVMArray,
  isVMClosure,
  isVMRecord,
  makeArray,
  makeBuiltinClosure,
  makeClosure,
  nullishRead,
  vmCompareStrings,
  vmGetIndex,
  vmGetProp,
  vmHasProp,
  vmLooseEquals,
  vmRecordRest,
  vmStrictEquals,
  vmOperand,
  vmToNumber,
  vmToPrimitive,
  vmToPropertyKey,
  vmTruthy,
  vmTypeof,
  type SlotCell,
  type VMClosure,
  type VMValue,
} from "./value.js"

/** Host capability call bridge supplied by the boundary layer. */
type HostCallFn = (
  importIndex: number,
  args: readonly VMValue[],
  budget: Budget,
  offset: number,
  source: DiagnosticSource
) => VMValue

type TaskRequest = {
  readonly importIndex: number
  readonly args: readonly VMValue[]
  readonly offset: number
}

type TaskContinuation = Generator<TaskRequest, VMValue, VMValue>
type TaskExecutor = (
  source: string,
  mod: BoundModule,
  constValues: readonly VMValue[],
  fnId: number,
  args: readonly VMValue[],
  hostCall: HostCallFn,
  budget: Budget
) => TaskContinuation

type CallFnImpl = (
  fnId: number,
  args: readonly VMValue[],
  captures: readonly SlotCell[],
  offset: number
) => VMValue

type Ctx = {
  jsxCall?: JsxCall
  readonly source: DiagnosticSource
  readonly mod: BoundModule
  readonly readConst: (slot: number) => VMValue
  readonly hostCall: HostCallFn
  readonly budget: Budget
  readonly allowCalls: boolean
  readonly invoke: InvokeFn
  callFn: CallFnImpl
}

type Frame = {
  readonly slots: (SlotCell | undefined)[]
  readonly captures: readonly SlotCell[]
  ret: VMValue
}

const BUILTIN_CLOSURES = new Map<string, VMClosure>()
const MODULE_FN_CLOSURES = new WeakMap<BoundModule, Map<number, VMClosure>>()

function canonicalBuiltinName(name: string): string {
  if (name === "Number.parseInt") {
    return "parseInt"
  }
  if (name === "Number.parseFloat") {
    return "parseFloat"
  }
  return name
}

function builtinClosure(name: string): VMClosure {
  const canonical = canonicalBuiltinName(name)
  let fn = BUILTIN_CLOSURES.get(canonical)
  if (fn === undefined) {
    fn = makeBuiltinClosure(canonical)
    BUILTIN_CLOSURES.set(canonical, fn)
  }
  return fn
}

function declaredFnClosure(ctx: Ctx, fnId: number, offset: number): VMClosure {
  fnAt(ctx, fnId, offset)
  ctx.budget.chargeMemory(1, ctx.source, offset)
  let byId = MODULE_FN_CLOSURES.get(ctx.mod)
  if (byId === undefined) {
    byId = new Map()
    MODULE_FN_CLOSURES.set(ctx.mod, byId)
  }
  let fn = byId.get(fnId)
  if (fn === undefined) {
    fn = makeClosure(fnId, [])
    byId.set(fnId, fn)
  }
  return fn
}

const NORMAL = 0
const BREAK = 1
const CONTINUE = 2
const RETURN = 3
type Signal = typeof NORMAL | typeof BREAK | typeof CONTINUE | typeof RETURN

const SHORT: unique symbol = Symbol("ts0.short-circuit")

function fail(
  ctx: Ctx,
  code:
    "TYPE_ERROR" | "DISALLOWED_CALL" | "DISALLOWED_METHOD" | "INTERNAL_ERROR",
  message: string,
  offset: number
): never {
  throw makeError(code, message, ctx.source, offset)
}

function fnAt(ctx: Ctx, fnId: number, offset: number): BoundFn {
  const fn = Number.isSafeInteger(fnId) ? ctx.mod.functions[fnId] : undefined
  if (fn === undefined) {
    return fail(ctx, "INTERNAL_ERROR", `Unknown function id ${fnId}.`, offset)
  }
  return fn
}

function checkSlotCount(ctx: Ctx, count: number, offset: number): void {
  if (!Number.isSafeInteger(count) || count < 0 || count > MAX_SLOTS) {
    fail(ctx, "INTERNAL_ERROR", "Invalid slot count.", offset)
  }
}

function allocSlots(
  count: number,
  budget: Budget,
  source: DiagnosticSource,
  offset: number
): (SlotCell | undefined)[] {
  if (count === 0) {
    return []
  }
  budget.chargeMemory(count, source, offset)
  return new Array<SlotCell | undefined>(count).fill(undefined)
}

function bindSlot(
  ctx: Ctx,
  frame: Frame,
  slot: number,
  value: VMValue,
  offset: number
): void {
  ctx.budget.chargeMemory(1, ctx.source, offset)
  frame.slots[slot] = { value, initialized: true }
}

function uninitializedBinding(ctx: Ctx, offset: number): never {
  return fail(
    ctx,
    "TYPE_ERROR",
    "Cannot access lexical binding before initialization.",
    offset
  )
}

function writeSlot(
  ctx: Ctx,
  frame: Frame,
  slot: number,
  value: VMValue,
  offset: number
): void {
  const existing = frame.slots[slot]
  if (existing === undefined || !existing.initialized) {
    uninitializedBinding(ctx, offset)
  }
  existing.value = value
}

function callFunction(
  ctx: Ctx,
  fnId: number,
  args: readonly VMValue[],
  captures: readonly SlotCell[],
  offset: number
): VMValue {
  const fn = fnAt(ctx, fnId, offset)
  ctx.budget.chargeFuel(1, ctx.source, offset)
  if (fn.source !== undefined && fn.source !== ctx.source) {
    ctx = createCtx(
      fn.source,
      ctx.mod,
      ctx.readConst,
      ctx.hostCall,
      ctx.budget,
      ctx.allowCalls,
      ctx.jsxCall
    )
  }
  const height = enterFunction(ctx, fn)
  try {
    const frame = bindFnFrame(ctx, fn, args, captures)
    const signal = execStmts(ctx, fn.body, frame)
    return signal === RETURN ? frame.ret : undefined
  } catch (e) {
    throw normalizeNativeError(e, ctx.source, fn.offset)
  } finally {
    ctx.budget.leaveStack(height)
  }
}

function enterFunction(ctx: Ctx, fn: BoundFn): number {
  const { budget, source } = ctx
  checkSlotCount(ctx, fn.slotCount, fn.offset)
  const height =
    Number.isSafeInteger(fn.stackHeight) && fn.stackHeight > 0
      ? fn.stackHeight
      : 1
  budget.enterStack(height, source, fn.offset)
  return height
}

function bindFnFrame(
  ctx: Ctx,
  fn: BoundFn,
  args: readonly VMValue[],
  captures: readonly SlotCell[]
): Frame {
  const frame: Frame = {
    slots: allocSlots(fn.slotCount, ctx.budget, ctx.source, fn.offset),
    captures,
    ret: undefined,
  }
  for (let i = 0; i < fn.params.length; i++) {
    bindParam(ctx, fn.params[i]!, i < args.length ? args[i] : undefined, frame)
  }
  return frame
}

function callClosure(
  ctx: Ctx,
  fn: VMClosure,
  args: readonly VMValue[],
  offset: number
): VMValue {
  const { builtinName } = fn
  if (builtinName !== undefined) {
    if (!ctx.allowCalls) {
      return fail(
        ctx,
        "DISALLOWED_CALL",
        "Module constants cannot call functions.",
        offset
      )
    }
    if (!hasBuiltin(builtinName)) {
      return fail(
        ctx,
        "DISALLOWED_CALL",
        `"${escapeErrorIdent(builtinName)}" is not an allowed builtin.`,
        offset
      )
    }
    return callBuiltin(
      builtinName,
      args,
      ctx.budget,
      ctx.invoke,
      ctx.source,
      offset
    )
  }
  return ctx.callFn(fn.fnId, args, fn.captures, offset)
}

function createCtx(
  source: DiagnosticSource,
  mod: BoundModule,
  readConst: (slot: number) => VMValue,
  hostCall: HostCallFn,
  budget: Budget,
  allowCalls: boolean,
  jsxCall?: JsxCall
): Ctx {
  const ctx: Ctx = {
    jsxCall,
    source,
    mod,
    readConst,
    hostCall,
    budget,
    allowCalls,
    invoke: (fn, args, offset) => callClosure(ctx, fn, args, offset ?? 0),
    callFn: allowCalls
      ? (fnId, args, captures, offset) =>
          callFunction(ctx, fnId, args, captures, offset)
      : (_fnId, _args, _captures, offset) =>
          fail(
            ctx,
            "DISALLOWED_CALL",
            "Module constants cannot call functions.",
            offset
          ),
  }
  if (allowCalls && mod.jsxCalls !== undefined) {
    const calls = mod.jsxCalls.get(source)
    const run = ctx.callFn
    // All guest call paths enter here with their arguments already evaluated.
    ctx.callFn = (id, args, captures, offset) => {
      const previous = ctx.jsxCall
      const next = calls?.get(offset)
      if (next === undefined) {
        return run(id, args, captures, offset)
      }
      budget.chargeMemory(1, source, next)
      ctx.jsxCall = { source, offset: next, parent: previous }
      try {
        return run(id, args, captures, offset)
      } finally {
        ctx.jsxCall = previous
      }
    }
  }
  return ctx
}

// ---------------------------------------------------------------------------
// Binding patterns
// ---------------------------------------------------------------------------

function iterableItems(
  ctx: Ctx,
  value: VMValue,
  offset: number,
  maxItems?: number
): readonly VMValue[] {
  if (isVMArray(value)) {
    return value.elements
  }
  if (typeof value === "string") {
    const out: string[] = []
    for (
      let i = 0;
      i < value.length && (maxItems === undefined || out.length < maxItems);
    ) {
      const cp = value.codePointAt(i)!
      const step = cp > 0xffff ? 2 : 1
      ctx.budget.chargeFuel(1, ctx.source, offset)
      ctx.budget.chargeMemory(1 + step, ctx.source, offset)
      out.push(value.slice(i, i + step))
      i += step
    }
    return out
  }
  return fail(ctx, "TYPE_ERROR", `${describe(value)} is not iterable.`, offset)
}

function bindParam(
  ctx: Ctx,
  param: BoundParam,
  input: VMValue,
  frame: Frame
): void {
  const { budget, source } = ctx
  budget.chargeFuel(1, source, param.offset)
  let value = input
  if (value === undefined && param.default !== undefined) {
    value = evalExpr(ctx, param.default, frame)
  }
  switch (param.kind) {
    case "id":
      bindSlot(ctx, frame, param.slot, value, param.offset)
      return
    case "obj": {
      if (value === null || value === undefined) {
        fail(
          ctx,
          "TYPE_ERROR",
          `Cannot destructure ${String(value)}.`,
          param.offset
        )
      }
      const used: string[] | undefined =
        param.restSlot === undefined ? undefined : []
      let usedReserved = 0
      try {
        for (const prop of param.props) {
          const key =
            typeof prop.key === "string"
              ? prop.key
              : vmToPropertyKey(
                  evalExpr(ctx, prop.key, frame),
                  budget,
                  source,
                  prop.offset
                )
          if (used !== undefined) {
            budget.chargeMemory(1, source, prop.offset)
            usedReserved += 1
            used.push(key)
          }
          bindParam(
            ctx,
            prop.param,
            vmGetProp(value, key, budget, source, prop.offset),
            frame
          )
        }
        if (param.restSlot !== undefined) {
          bindSlot(
            ctx,
            frame,
            param.restSlot,
            isVMRecord(value)
              ? vmRecordRest(value, used!, budget, source, param.offset)
              : restFromEntries(ctx, value, used!, param.offset),
            param.offset
          )
        }
      } finally {
        if (usedReserved > 0) {
          budget.releaseMemory(usedReserved)
        }
      }
      return
    }
    case "arr": {
      const maxItems =
        param.restSlot === undefined ? param.elems.length : undefined
      const items = iterableItems(ctx, value, param.offset, maxItems)
      for (let i = 0; i < param.elems.length; i++) {
        const elem = param.elems[i]
        if (elem !== null && elem !== undefined) {
          bindParam(ctx, elem, i < items.length ? items[i] : undefined, frame)
        }
      }
      if (param.restSlot !== undefined) {
        const restLen = Math.max(0, items.length - param.elems.length)
        if (restLen + 1 > budget.memoryLeft) {
          throw makeError(
            "MEMORY_LIMIT",
            "Memory limit exceeded.",
            source,
            param.offset
          )
        }
        const rest = items.slice(param.elems.length)
        if (isVMArray(value)) {
          budget.chargeFuel(rest.length, source, param.offset)
        }
        bindSlot(
          ctx,
          frame,
          param.restSlot,
          makeArray(rest, budget, source, param.offset),
          param.offset
        )
      }
      return
    }
  }
}

function restFromEntries(
  ctx: Ctx,
  value: VMValue,
  omitted: readonly string[],
  offset: number
): VMValue {
  const omit = new Set(omitted)
  const builder = createRecordBuilder(ctx.budget, ctx.source, offset)
  forEachOwnEntry(
    value,
    ctx.budget,
    (k, val) => {
      if (!omit.has(k)) {
        addRecordEntry(builder, k, val, ctx.budget, ctx.source, offset)
      }
    },
    ctx.source,
    offset
  )
  return finalizeRecord(builder, ctx.budget, ctx.source, offset)
}

// ---------------------------------------------------------------------------
// Statements
// ---------------------------------------------------------------------------

function execStmts(
  ctx: Ctx,
  stmts: readonly BoundStmt[],
  frame: Frame
): Signal {
  for (const stmt of stmts) {
    const signal = execStmt(ctx, stmt, frame)
    if (signal !== NORMAL) {
      return signal
    }
  }
  return NORMAL
}

function execStmt(ctx: Ctx, stmt: BoundStmt, frame: Frame): Signal {
  const { budget, source } = ctx
  budget.chargeFuel(1, source, stmt.offset)
  switch (stmt.kind) {
    case "bindParam": {
      const value =
        stmt.init === undefined ? undefined : evalExpr(ctx, stmt.init, frame)
      bindParam(ctx, stmt.param, value, frame)
      return NORMAL
    }
    case "assignSlot":
      writeSlot(
        ctx,
        frame,
        stmt.slot,
        evalExpr(ctx, stmt.value, frame),
        stmt.offset
      )
      return NORMAL
    case "if":
      if (vmTruthy(evalExpr(ctx, stmt.test, frame))) {
        return execStmts(ctx, stmt.then, frame)
      }
      if (stmt.else !== undefined) {
        return execStmts(ctx, stmt.else, frame)
      }
      return NORMAL
    case "switch":
      return execSwitch(ctx, stmt, frame)
    case "forOf": {
      const items = forOfItems(ctx, stmt, frame)
      for (let i = 0; i < items.length; i++) {
        budget.chargeFuel(1, source, stmt.offset)
        bindParam(ctx, stmt.param, items[i], frame)
        const signal = execStmts(ctx, stmt.body, frame)
        if (signal === BREAK) {
          break
        }
        if (signal === RETURN) {
          return RETURN
        }
      }
      return NORMAL
    }
    case "loop":
      nextIteration(ctx, stmt, frame)
      while (loopTest(ctx, stmt, frame)) {
        const signal = execStmts(ctx, stmt.body, frame)
        if (signal === BREAK) {
          break
        }
        if (signal === RETURN) {
          return RETURN
        }
        nextIteration(ctx, stmt, frame)
        execStmts(ctx, stmt.update, frame)
      }
      return NORMAL
    case "break":
      return BREAK
    case "continue":
      return CONTINUE
    case "return":
      frame.ret =
        stmt.value === undefined ? undefined : evalExpr(ctx, stmt.value, frame)
      return RETURN
    case "expr":
      evalExpr(ctx, stmt.value, frame)
      return NORMAL
  }
}

function execSwitch(
  ctx: Ctx,
  stmt: Extract<BoundStmt, { kind: "switch" }>,
  frame: Frame
): Signal {
  const { cases } = stmt
  for (let i = switchStart(ctx, stmt, frame); i < cases.length; i++) {
    const signal = execStmts(ctx, cases[i]!.body, frame)
    if (signal === BREAK) {
      return NORMAL
    }
    if (signal !== NORMAL) {
      return signal
    }
  }
  return NORMAL
}

type LoopStmt = Extract<BoundStmt, { kind: "loop" }>

/** Charges an iteration and evaluates the loop test. */
function loopTest(ctx: Ctx, stmt: LoopStmt, frame: Frame): boolean {
  ctx.budget.chargeFuel(1, ctx.source, stmt.offset)
  return stmt.test === undefined || vmTruthy(evalExpr(ctx, stmt.test, frame))
}

// CreatePerIterationEnvironment: a header `let` gets a fresh cell only when a
// closure holds the current one, the only case where the copy is observable.
function nextIteration(ctx: Ctx, stmt: LoopStmt, frame: Frame): void {
  for (const slot of stmt.perIteration) {
    const cell = frame.slots[slot]
    if (cell?.captured) {
      bindSlot(ctx, frame, slot, cell.value, stmt.offset)
    }
  }
}

function forOfItems(
  ctx: Ctx,
  stmt: Extract<BoundStmt, { kind: "forOf" }>,
  frame: Frame
): readonly VMValue[] {
  const iter = evalExpr(ctx, stmt.iterable, frame)
  if (!isVMArray(iter) && typeof iter !== "string") {
    return fail(
      ctx,
      "TYPE_ERROR",
      `for...of expects an array or a string, got ${describe(iter)}.`,
      stmt.offset
    )
  }
  return iterableItems(ctx, iter, stmt.offset)
}

function switchStart(
  ctx: Ctx,
  stmt: Extract<BoundStmt, { kind: "switch" }>,
  frame: Frame
): number {
  const disc = evalExpr(ctx, stmt.disc, frame)
  const declared = stmt.declaredSlots
  if (declared !== undefined) {
    ctx.budget.chargeFuel(declared.length, ctx.source, stmt.offset)
    for (let i = 0; i < declared.length; i++) {
      frame.slots[declared[i]!] = undefined
    }
  }
  const { cases } = stmt
  let start = -1
  for (let i = 0; i < cases.length; i++) {
    const test = cases[i]!.test
    if (
      test !== null &&
      vmStrictEquals(
        disc,
        evalExpr(ctx, test, frame),
        ctx.budget,
        ctx.source,
        cases[i]!.offset
      )
    ) {
      start = i
      break
    }
  }
  if (start < 0) {
    start = cases.findIndex((c) => c.test === null)
  }
  return start < 0 ? cases.length : start
}

// ---------------------------------------------------------------------------
// Expressions
// ---------------------------------------------------------------------------

function withEvalArgs<T>(
  ctx: Ctx,
  args: readonly BoundExpr[],
  frame: Frame,
  offset: number,
  run: (vals: VMValue[]) => T
): T {
  const vals: VMValue[] = []
  let reserved = 0
  try {
    for (let i = 0; i < args.length; i++) {
      const arg = args[i]!
      if (arg.kind !== "spread") {
        const val = evalExpr(ctx, arg, frame)
        ctx.budget.chargeMemory(1, ctx.source, offset)
        reserved += 1
        vals.push(val)
        continue
      }
      const items = iterableItems(
        ctx,
        evalExpr(ctx, arg.arg, frame),
        arg.offset
      )
      ctx.budget.chargeFuel(items.length, ctx.source, arg.offset)
      ctx.budget.chargeMemory(items.length, ctx.source, offset)
      reserved += items.length
      for (let j = 0; j < items.length; j++) {
        vals.push(items[j])
      }
    }
    return run(vals)
  } finally {
    if (reserved > 0) {
      ctx.budget.releaseMemory(reserved)
    }
  }
}

function evalExpr(ctx: Ctx, expr: BoundExpr, frame: Frame): VMValue {
  const { budget, source } = ctx
  budget.chargeFuel(1, source, expr.offset)
  switch (expr.kind) {
    case "lit":
      return expr.value
    case "slot": {
      const loc = expr.loc
      switch (loc.kind) {
        case "local": {
          const cell = frame.slots[loc.slot]
          if (cell === undefined || !cell.initialized) {
            return uninitializedBinding(ctx, expr.offset)
          }
          return cell.value
        }
        case "capture": {
          const cell = frame.captures[loc.slot]
          if (cell === undefined || !cell.initialized) {
            return uninitializedBinding(ctx, expr.offset)
          }
          return cell.value
        }
        case "const":
          return ctx.readConst(loc.slot)
        case "fn":
          return declaredFnClosure(ctx, loc.fnId, expr.offset)
      }
      return fail(ctx, "INTERNAL_ERROR", "Unknown slot kind.", 0)
    }
    case "builtin":
      if (!hasBuiltin(expr.name)) {
        return fail(
          ctx,
          "DISALLOWED_CALL",
          `"${escapeErrorIdent(expr.name)}" is not an allowed builtin.`,
          expr.offset
        )
      }
      budget.chargeMemory(1, source, expr.offset)
      return builtinClosure(expr.name)
    case "array":
      return evalArray(ctx, expr, frame)
    case "object":
      return evalObject(ctx, expr, frame)
    case "jsxChild": {
      const child = evalExpr(ctx, expr.value, frame)
      if (isVMArray(child) && child.depth > budget.maxValueDepth) {
        throw makeError(
          "DEPTH_LIMIT",
          `Value nesting exceeds ${budget.maxValueDepth} levels.`,
          source,
          expr.offset
        )
      }
      return normalizeJsxChild(child, ctx, expr.offset)
    }
    case "unary": {
      const v = evalExpr(ctx, expr.arg, frame)
      switch (expr.op) {
        case "!":
          return !vmTruthy(v)
        case "-":
          return -num(ctx, v, expr.offset, expr.op)
        case "+":
          return num(ctx, v, expr.offset, expr.op)
        case "typeof":
          return vmTypeof(v)
      }
      return fail(ctx, "INTERNAL_ERROR", "Unknown unary operator.", 0)
    }
    case "binary":
      return evalBinary(
        ctx,
        expr.op,
        evalExpr(ctx, expr.left, frame),
        evalExpr(ctx, expr.right, frame),
        expr.offset
      )
    case "logical": {
      const left = evalExpr(ctx, expr.left, frame)
      switch (expr.op) {
        case "&&":
          return vmTruthy(left) ? evalExpr(ctx, expr.right, frame) : left
        case "||":
          return vmTruthy(left) ? left : evalExpr(ctx, expr.right, frame)
        case "??":
          return left === null || left === undefined
            ? evalExpr(ctx, expr.right, frame)
            : left
      }
      return fail(ctx, "INTERNAL_ERROR", "Unknown logical operator.", 0)
    }
    case "cond":
      return vmTruthy(evalExpr(ctx, expr.test, frame))
        ? evalExpr(ctx, expr.then, frame)
        : evalExpr(ctx, expr.else, frame)
    case "template":
      return evalTemplate(ctx, expr, frame)
    case "closure": {
      const target = fnAt(ctx, expr.fnId, expr.offset)
      const captures: SlotCell[] = []
      for (const c of target.captures) {
        if (c.from === "local") {
          let cell = frame.slots[c.slot]
          if (cell === undefined) {
            budget.chargeMemory(1, source, expr.offset)
            cell = { value: undefined, initialized: false }
            frame.slots[c.slot] = cell
          }
          cell.captured = true
          captures.push(cell)
        } else {
          captures.push(frame.captures[c.slot]!)
        }
      }
      budget.chargeMemory(1 + captures.length, source, expr.offset)
      return makeClosure(expr.fnId, captures)
    }
    case "callImport":
      return withEvalArgs(ctx, expr.args, frame, expr.offset, (args) => {
        budget.chargeFuel(1, source, expr.offset)
        return ctx.hostCall(expr.importIndex, args, budget, expr.offset, source)
      })
    case "callBuiltin": {
      if (!ctx.allowCalls) {
        return fail(
          ctx,
          "DISALLOWED_CALL",
          "Module constants cannot call functions.",
          expr.offset
        )
      }
      if (!hasBuiltin(expr.name)) {
        return fail(
          ctx,
          "DISALLOWED_CALL",
          `"${escapeErrorIdent(expr.name)}" is not an allowed builtin.`,
          expr.offset
        )
      }
      return withEvalArgs(ctx, expr.args, frame, expr.offset, (args) =>
        callBuiltin(expr.name, args, budget, ctx.invoke, source, expr.offset)
      )
    }
    case "callFn":
      return withEvalArgs(ctx, expr.args, frame, expr.offset, (args) =>
        ctx.callFn(expr.fnId, args, [], expr.offset)
      )
    case "callExpr": {
      const callee = evalExpr(ctx, expr.callee, frame)
      if (!isVMClosure(callee)) {
        return fail(
          ctx,
          "TYPE_ERROR",
          `${describe(callee)} is not a function.`,
          expr.offset
        )
      }
      return withEvalArgs(ctx, expr.args, frame, expr.offset, (args) =>
        callClosure(ctx, callee, args, expr.offset)
      )
    }
    case "chain":
      return evalChain(ctx, expr, frame)
  }
  return fail(ctx, "INTERNAL_ERROR", "Unknown expression kind.", 0)
}

function normalizeJsxChild(value: VMValue, ctx: Ctx, offset: number): VMValue {
  if (!isVMArray(value)) {
    return value ?? null
  }
  const { budget, source } = ctx
  const elements = value.elements
  budget.chargeFuel(elements.length, source, offset)
  const arrayCost = elements.length + 1
  let out: VMValue[] | undefined
  for (let i = 0; i < elements.length; i++) {
    const item = elements[i]
    const child = normalizeJsxChild(item, ctx, offset)
    if (!Object.is(child, item)) {
      if (out === undefined) {
        budget.chargeMemory(arrayCost, source, offset)
        out = elements.slice()
      }
      out[i] = child
    }
  }
  return out === undefined
    ? value
    : makeArray(out, budget, source, offset, arrayCost)
}

function evalArray(
  ctx: Ctx,
  expr: Extract<BoundExpr, { kind: "array" }>,
  frame: Frame
): VMValue {
  ctx.budget.chargeMemory(1, ctx.source, expr.offset)
  const out: VMValue[] = []
  let reserved = 1
  for (const elem of expr.elems) {
    if (elem.kind === "elem") {
      const item = evalExpr(ctx, elem.value, frame)
      ctx.budget.chargeMemory(1, ctx.source, elem.offset)
      reserved += 1
      out.push(item)
    } else {
      const arg = evalExpr(ctx, elem.arg, frame)
      const items = iterableItems(ctx, arg, elem.offset)
      if (isVMArray(arg)) {
        ctx.budget.chargeFuel(items.length, ctx.source, elem.offset)
      }
      if (items.length > 0) {
        ctx.budget.chargeMemory(items.length, ctx.source, elem.offset)
        reserved += items.length
      }
      for (let i = 0; i < items.length; i++) {
        out.push(items[i]!)
      }
    }
  }
  return makeArray(out, ctx.budget, ctx.source, expr.offset, reserved)
}

function evalObject(
  ctx: Ctx,
  expr: Extract<BoundExpr, { kind: "object" }>,
  frame: Frame
): VMValue {
  const { budget, source } = ctx
  const builder = createRecordBuilder(budget, source, expr.offset)
  for (const prop of expr.props) {
    if (prop.kind === "prop") {
      const key =
        typeof prop.key === "string"
          ? prop.key
          : vmToPropertyKey(
              evalExpr(ctx, prop.key, frame),
              budget,
              source,
              prop.offset
            )
      addRecordEntry(
        builder,
        key,
        evalExpr(ctx, prop.value, frame),
        budget,
        source,
        prop.offset
      )
    } else {
      const v = evalExpr(ctx, prop.arg, frame)
      forEachOwnEntry(
        v,
        budget,
        (k, val) =>
          addRecordEntry(builder, k, val, budget, source, prop.offset),
        source,
        prop.offset
      )
    }
  }
  const { offset, jsx } = expr
  const site =
    jsx !== undefined && ctx.jsxCall !== undefined
      ? { ...jsx, call: ctx.jsxCall }
      : jsx
  if (jsx?.type === undefined) {
    return finalizeRecord(builder, budget, source, offset, site)
  }
  const child = builder.values.get("children")
  builder.values.delete("children")
  const props = finalizeRecord(builder, budget, source, offset)
  const children = isVMArray(child)
    ? child
    : makeArray(child === undefined ? [] : [child], budget, source, offset)
  const descriptor = createRecordBuilder(budget, source, offset)
  budget.chargeMemory(jsx.type.length, source, offset)
  addRecordEntry(descriptor, "type", jsx.type, budget, source, offset)
  addRecordEntry(descriptor, "props", props, budget, source, offset)
  addRecordEntry(descriptor, "children", children, budget, source, offset)
  return finalizeRecord(descriptor, budget, source, offset, site)
}

function evalTemplate(
  ctx: Ctx,
  expr: Extract<BoundExpr, { kind: "template" }>,
  frame: Frame
): VMValue {
  const { budget, source } = ctx
  const first = expr.quasis[0] ?? ""
  const parts: string[] = []
  let reserved = 0
  if (first.length > 0) {
    budget.chargeMemory(first.length, source, expr.offset)
    reserved += first.length
    parts.push(first)
  }
  for (let i = 0; i < expr.exprs.length; i++) {
    const sub = expr.exprs[i]!
    const piece = String(
      vmOperand(evalExpr(ctx, sub, frame), "A template", source, sub.offset)
    )
    const quasi = expr.quasis[i + 1] ?? ""
    if (piece.length > 0) {
      budget.chargeMemory(piece.length, source, expr.offset)
      reserved += piece.length
      parts.push(piece)
    }
    if (quasi.length > 0) {
      budget.chargeMemory(quasi.length, source, expr.offset)
      reserved += quasi.length
      parts.push(quasi)
    }
  }
  if (reserved === 0) {
    budget.chargeMemory(1, source, expr.offset)
  }
  return parts.join("")
}

function evalBinary(
  ctx: Ctx,
  op: Extract<BoundExpr, { kind: "binary" }>["op"],
  left: VMValue,
  right: VMValue,
  offset: number
): VMValue {
  const { budget, source } = ctx
  switch (op) {
    case "===":
      return vmStrictEquals(left, right, budget, source, offset)
    case "!==":
      return !vmStrictEquals(left, right, budget, source, offset)
    case "==":
      return vmLooseEquals(left, right, budget, source, offset)
    case "!=":
      return !vmLooseEquals(left, right, budget, source, offset)
    case "+": {
      const l = vmOperand(left, "`+`", source, offset)
      const r = vmOperand(right, "`+`", source, offset)
      if (typeof l === "string" || typeof r === "string") {
        const ls = typeof l === "string" ? l : String(l)
        const rs = typeof r === "string" ? r : String(r)
        budget.reserveString(ls.length + rs.length, source, offset)
        return ls + rs
      }
      return (
        vmToNumber(l, budget, source, offset) +
        vmToNumber(r, budget, source, offset)
      )
    }
    case "-":
      return num(ctx, left, offset, op) - num(ctx, right, offset, op)
    case "*":
      return num(ctx, left, offset, op) * num(ctx, right, offset, op)
    case "/":
      return num(ctx, left, offset, op) / num(ctx, right, offset, op)
    case "%":
      return num(ctx, left, offset, op) % num(ctx, right, offset, op)
    case "**":
      return num(ctx, left, offset, op) ** num(ctx, right, offset, op)
    case "<":
    case "<=":
    case ">":
    case ">=": {
      const l = vmToPrimitive(left, budget, source, offset)
      const r = vmToPrimitive(right, budget, source, offset)
      if (typeof l === "string" && typeof r === "string") {
        return compare(op, vmCompareStrings(l, r, budget, source, offset), 0)
      }
      return compare(
        op,
        vmToNumber(l, budget, source, offset),
        vmToNumber(r, budget, source, offset)
      )
    }
  }
  return fail(ctx, "INTERNAL_ERROR", "Unknown binary operator.", offset)
}

function num(ctx: Ctx, v: VMValue, offset: number, op: string): number {
  return vmToNumber(
    vmOperand(v, `\`${op}\``, ctx.source, offset),
    ctx.budget,
    ctx.source,
    offset
  )
}

function compare<T extends string | number>(
  op: "<" | "<=" | ">" | ">=",
  l: T,
  r: T
): boolean {
  switch (op) {
    case "<":
      return l < r
    case "<=":
      return l <= r
    case ">":
      return l > r
    case ">=":
      return l >= r
  }
}

// ---------------------------------------------------------------------------
// Member / index / call chains
// ---------------------------------------------------------------------------

function readMember(
  ctx: Ctx,
  cur: VMValue,
  key: string,
  offset: number
): VMValue {
  if (hasMethod(cur, key)) {
    return fail(
      ctx,
      "DISALLOWED_METHOD",
      `Method "${escapeErrorIdent(key)}" can only be called, not read.`,
      offset
    )
  }
  return vmGetProp(cur, key, ctx.budget, ctx.source, offset)
}

function linkKey(
  ctx: Ctx,
  link: Exclude<BoundChainLink, { kind: "call" }>,
  frame: Frame
): string {
  if (link.kind === "member") {
    return link.prop
  }
  return vmToPropertyKey(
    evalExpr(ctx, link.key, frame),
    ctx.budget,
    ctx.source,
    link.offset
  )
}

function callMember(
  ctx: Ctx,
  cur: VMValue,
  key: string,
  call: Extract<BoundChainLink, { kind: "call" }>,
  frame: Frame
): VMValue | typeof SHORT {
  const { budget, source } = ctx
  const offset = call.offset
  if (isVMRecord(cur) && vmHasProp(cur, key, budget, source, offset)) {
    const callee = vmGetProp(cur, key, budget, source, offset)
    if (call.optional && (callee === null || callee === undefined)) {
      return SHORT
    }
    if (!isVMClosure(callee)) {
      return fail(
        ctx,
        "TYPE_ERROR",
        `"${escapeErrorIdent(key)}" is not a function.`,
        offset
      )
    }
    return withEvalArgs(ctx, call.args, frame, offset, (args) =>
      callClosure(ctx, callee, args, offset)
    )
  }
  if (hasMethod(cur, key)) {
    return withEvalArgs(ctx, call.args, frame, offset, (args) =>
      callMethod(cur, key, args, budget, ctx.invoke, source, offset)
    )
  }
  const callee = vmGetProp(cur, key, budget, source, offset)
  if (isVMClosure(callee)) {
    return withEvalArgs(ctx, call.args, frame, offset, (args) =>
      callClosure(ctx, callee, args, offset)
    )
  }
  if (callee === null || callee === undefined) {
    if (call.optional) {
      return SHORT
    }
    return fail(
      ctx,
      "DISALLOWED_METHOD",
      `Method "${escapeErrorIdent(key)}" is not allowed on ${describe(cur)}.${methodHint(cur, key)}`,
      offset
    )
  }
  return fail(
    ctx,
    "TYPE_ERROR",
    `"${escapeErrorIdent(key)}" is not a function.`,
    offset
  )
}

type ChainExpr = Extract<BoundExpr, { kind: "chain" }>

/**
 * Names the nullish expression read at `end` and, when it was read at `from`
 * from a record or array, what that parent holds.
 */
function nullishLink(
  ctx: Ctx,
  expr: ChainExpr,
  end: number,
  cur: null | undefined,
  key: VMValue,
  parent: VMValue,
  from: number
): never {
  const { source } = ctx
  const code = (to: number): string => {
    const text = (typeof source === "string" ? source : source.text)
      .slice(expr.offset, to)
      .replace(/\s+/g, " ")
      .trim()
    return `\`${escapeErrorIdent(text.length > 39 ? "..." + text.slice(-36) : text)}\``
  }
  return nullishRead(
    cur,
    typeof key === "string" || typeof key === "number" ? String(key) : "?",
    source,
    end,
    `${code(end)} is ${cur}; ${
      from < 0
        ? ""
        : isVMRecord(parent)
          ? `${code(from)} has keys: ${parent.keys.slice(0, 8).map(escapeErrorIdent).join(", ") || "none"}; `
          : isVMArray(parent)
            ? `${code(from)} has length ${parent.length}; `
            : ""
    }`
  )
}

function evalChain(ctx: Ctx, expr: ChainExpr, frame: Frame): VMValue {
  const { budget, source } = ctx
  const links = expr.links
  let cur = evalExpr(ctx, expr.base, frame)
  // The value `cur` was read from, and that read's offset, or -1 after a call.
  let parent: VMValue
  let from = -1
  let i = 0
  while (i < links.length) {
    const link = links[i]!
    if (link.optional && (cur === null || cur === undefined)) {
      return undefined
    }
    budget.chargeFuel(1, source, link.offset)
    if (link.kind === "call") {
      if (!isVMClosure(cur)) {
        return fail(
          ctx,
          "TYPE_ERROR",
          `${describe(cur)} is not a function.`,
          link.offset
        )
      }
      const callee = cur
      cur = withEvalArgs(ctx, link.args, frame, link.offset, (args) =>
        callClosure(ctx, callee, args, link.offset)
      )
      from = -1
      i += 1
      continue
    }
    const next = links[i + 1]
    if (next !== undefined && next.kind === "call") {
      const key = linkKey(ctx, link, frame)
      if (cur === null || cur === undefined) {
        return nullishLink(ctx, expr, link.offset, cur, key, parent, from)
      }
      const result = callMember(ctx, cur, key, next, frame)
      if (result === SHORT) {
        return undefined
      }
      cur = result
      from = -1
      i += 2
      continue
    }
    const key =
      link.kind === "member" ? link.prop : evalExpr(ctx, link.key, frame)
    if (cur === null || cur === undefined) {
      return nullishLink(ctx, expr, link.offset, cur, key, parent, from)
    }
    parent = cur
    from = link.offset
    cur =
      typeof key === "string"
        ? readMember(ctx, cur, key, link.offset)
        : vmGetIndex(cur, key, budget, source, link.offset)
    i += 1
  }
  return cur
}

// ---------------------------------------------------------------------------
// Entry points
// ---------------------------------------------------------------------------

function normalizeNativeError(
  e: unknown,
  source: DiagnosticSource,
  offset: number
): unknown {
  if (e instanceof RangeError && !(e instanceof Ts0Error)) {
    return makeError(
      "STACK_OVERFLOW",
      "Maximum call stack size exceeded.",
      source,
      offset
    )
  }
  return e
}

/** Evaluates call-free module constants in order into a fresh slot table. */
function evalModuleConsts(
  source: string,
  mod: BoundModule,
  budget: Budget
): readonly VMValue[] {
  const count = mod.constSlotCount
  if (!Number.isSafeInteger(count) || count < 0 || count > MAX_SLOTS) {
    throw makeError("INTERNAL_ERROR", "Invalid constant slot count.")
  }
  const constSlots = allocSlots(count, budget, source, 0)
  const hostCall: HostCallFn = (_index, _args, _budget, offset) => {
    throw makeError(
      "DISALLOWED_CALL",
      "Module constants cannot call host functions.",
      source,
      offset
    )
  }
  let ctx = createCtx(
    source,
    mod,
    (slot) => constSlots[slot]?.value,
    hostCall,
    budget,
    false
  )
  const frame: Frame = { slots: constSlots, captures: [], ret: undefined }
  let activeOrigin: DiagnosticSource = source
  let activeOffset = 0
  try {
    for (const c of mod.consts) {
      const origin = c.source ?? source
      activeOrigin = origin
      activeOffset = c.offset
      if (ctx.source !== origin) {
        ctx = createCtx(origin, mod, ctx.readConst, hostCall, budget, false)
      }
      budget.chargeFuel(1, origin, c.offset)
      bindParam(ctx, c.param, evalExpr(ctx, c.init, frame), frame)
    }
  } catch (e) {
    throw normalizeNativeError(e, activeOrigin, activeOffset)
  }
  return Object.freeze(constSlots.map((c) => c?.value))
}

/** Runs bound function `fnId` with `args`; the entry point for every call. */
function runBoundFn(
  source: string,
  mod: BoundModule,
  constValues: readonly VMValue[],
  fnId: number,
  args: readonly VMValue[],
  hostCall: HostCallFn,
  budget: Budget,
  captures: readonly SlotCell[] = []
): VMValue {
  const ctx = createCtx(
    source,
    mod,
    (slot) => constValues[slot],
    hostCall,
    budget,
    true
  )
  const offset = fnAt(ctx, fnId, 0).offset
  try {
    return callFunction(ctx, fnId, args, captures, offset)
  } catch (e) {
    throw normalizeNativeError(e, source, offset)
  }
}

export {
  bindFnFrame,
  bindParam,
  BREAK,
  createCtx,
  enterFunction,
  evalExpr,
  evalModuleConsts,
  execStmt,
  execStmts,
  fnAt,
  forOfItems,
  loopTest,
  nextIteration,
  NORMAL,
  normalizeNativeError,
  RETURN,
  runBoundFn,
  switchStart,
  withEvalArgs,
  writeSlot,
}
export type {
  Ctx,
  Frame,
  HostCallFn,
  Signal,
  TaskContinuation,
  TaskExecutor,
  TaskRequest,
}
