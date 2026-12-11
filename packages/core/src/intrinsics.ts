import {
  ARRAY_METHOD_HINTS,
  type DiagnosticSource,
  escapeErrorIdent,
  makeError,
} from "./errors.js"
import type { Budget } from "./budget.js"
import {
  addRecordEntry,
  createRecordBuilder,
  describe,
  finalizeRecord,
  isArrayIndexKey,
  isVMArray,
  isVMClosure,
  isVMRecord,
  makeArray,
  vmCompareStrings,
  vmHasProp,
  vmJoin,
  vmOwnEntries,
  vmStrictEquals,
  vmToNumber,
  vmToPropertyKey,
  vmToString,
  vmTruthy,
  type VMArray,
  type VMClosure,
  type VMValue,
} from "./value.js"

/** Calls a guest closure; supplied by the VM so this module never imports it. */
type InvokeFn = (
  fn: VMClosure,
  args: readonly VMValue[],
  offset?: number
) => VMValue

const BUILTIN_NAMES: ReadonlySet<string> = new Set([
  "Number",
  "String",
  "Boolean",
  "isFinite",
  "isNaN",
  "parseFloat",
  "parseInt",
  "Number.isFinite",
  "Number.isNaN",
  "Number.isInteger",
  "Number.isSafeInteger",
  "Number.parseFloat",
  "Number.parseInt",
  "Math.round",
  "Math.floor",
  "Math.ceil",
  "Math.trunc",
  "Math.abs",
  "Math.sign",
  "Math.min",
  "Math.max",
  "Math.sqrt",
  "Math.pow",
  "Math.exp",
  "Math.log",
  "Math.log2",
  "Math.log10",
  "Math.sin",
  "Math.cos",
  "Math.atan2",
  "Array.isArray",
  "Array.from",
  "Object.keys",
  "Object.values",
  "Object.entries",
  "Object.fromEntries",
  "Object.hasOwn",
])

const STRING_METHOD_NAMES: ReadonlySet<string> = new Set([
  "trim",
  "trimStart",
  "trimEnd",
  "slice",
  "substring",
  "startsWith",
  "endsWith",
  "includes",
  "indexOf",
  "lastIndexOf",
  "split",
  "replace",
  "replaceAll",
  "toLowerCase",
  "toUpperCase",
  "padStart",
  "padEnd",
  "repeat",
  "at",
  "charAt",
  "toString",
])

const ARRAY_METHOD_NAMES: ReadonlySet<string> = new Set([
  "map",
  "filter",
  "flatMap",
  "find",
  "findIndex",
  "findLast",
  "findLastIndex",
  "some",
  "every",
  "includes",
  "indexOf",
  "lastIndexOf",
  "slice",
  "concat",
  "join",
  "at",
  "flat",
  "reduce",
  "toSorted",
  "toReversed",
  "toSpliced",
  "with",
])

const NUMBER_METHOD_NAMES: ReadonlySet<string> = new Set([
  "toFixed",
  "toString",
])

const NO_REGEXP = "There is no RegExp; use includes, indexOf or split."

const STRING_METHOD_HINTS: ReadonlyMap<string, string> = new Map([
  ["match", NO_REGEXP],
  ["matchAll", NO_REGEXP],
  ["search", NO_REGEXP],
  ["localeCompare", "Use < or >."],
])

/** Repair for a method the receiver does not have, or "". */
function methodHint(receiver: VMValue, name: string): string {
  if (isVMArray(receiver)) {
    return ` ${ARRAY_METHOD_HINTS.get(name) ?? `Array methods: ${[...ARRAY_METHOD_NAMES].join(", ")}.`}`
  }
  if (typeof receiver === "string") {
    return ` ${STRING_METHOD_HINTS.get(name) ?? `String methods: ${[...STRING_METHOD_NAMES].join(", ")}.`}`
  }
  return typeof receiver === "number"
    ? ` Number methods: ${[...NUMBER_METHOD_NAMES].join(", ")}.`
    : ""
}

function hasBuiltin(name: string): boolean {
  return BUILTIN_NAMES.has(name)
}

/** Whether `name` is an allowlisted method of the primitive or array `receiver`. */
function hasMethod(receiver: VMValue, name: string): boolean {
  switch (typeof receiver) {
    case "string":
      return STRING_METHOD_NAMES.has(name)
    case "number":
      return NUMBER_METHOD_NAMES.has(name)
    case "boolean":
      return name === "toString"
    default:
      return isVMArray(receiver) && ARRAY_METHOD_NAMES.has(name)
  }
}

/** Per-call context threaded through the helpers below. */
type Call = {
  readonly args: readonly VMValue[]
  readonly budget: Budget
  readonly invoke: InvokeFn
  readonly source?: DiagnosticSource
  readonly offset?: number
}

function arg(c: Call, i: number): VMValue {
  return i < c.args.length ? c.args[i] : undefined
}

function num(c: Call, v: VMValue): number {
  return vmToNumber(v, c.budget, c.source, c.offset)
}

/** JS `ToIntegerOrInfinity`. */
function toInt(c: Call, v: VMValue): number {
  return Math.trunc(num(c, v)) || 0
}

function optNum(c: Call, v: VMValue): number | undefined {
  return v === undefined ? undefined : num(c, v)
}

function str(c: Call, v: VMValue): string {
  return vmToString(v, c.budget, c.source, c.offset)
}

/** Charges fuel proportional to `units` of linear work (16 units per fuel). */
function work(c: Call, units: number): void {
  c.budget.chargeFuel(1 + Math.ceil(units / 16), c.source, c.offset)
}

/** Upper bound on native substring-search character comparisons. */
function searchComparisons(n: number, m: number): number {
  return m > 0 && m <= n ? m * (n - m + 1) : 0
}

function alloc(c: Call, s: string): string {
  c.budget.reserveString(s.length, c.source, c.offset)
  return s
}

function ensureMemory(c: Call, units: number): void {
  if (units > c.budget.memoryLeft) {
    throw makeError(
      "MEMORY_LIMIT",
      "Memory limit exceeded.",
      c.source,
      c.offset
    )
  }
}

function caseConvert(s: string, upper: boolean, c: Call): string {
  work(c, s.length)
  ensureMemory(c, Math.max(1, s.length))
  const maxFactor = upper ? 3 : 2
  if (s.length * maxFactor > c.budget.memoryLeft) {
    let outLen = 0
    for (let i = 0; i < s.length;) {
      let end = Math.min(i + 256, s.length)
      if (
        end < s.length &&
        s.charCodeAt(end - 1) >= 0xd800 &&
        s.charCodeAt(end - 1) <= 0xdbff
      ) {
        end -= 1
        if (end === i) {
          end = i + 2
        }
      }
      const chunk = s.slice(i, end)
      outLen += (upper ? chunk.toUpperCase() : chunk.toLowerCase()).length
      ensureMemory(c, outLen)
      i = end
    }
  }
  return alloc(c, upper ? s.toUpperCase() : s.toLowerCase())
}

function sliceIndex(raw: number, len: number): number {
  return raw < 0 ? Math.max(len + raw, 0) : Math.min(raw, len)
}

function sliceRange(
  c: Call,
  len: number,
  startArg: VMValue,
  endArg: VMValue
): readonly [number, number] {
  const start = sliceIndex(toInt(c, startArg), len)
  const end = endArg === undefined ? len : sliceIndex(toInt(c, endArg), len)
  return [start, Math.max(start, end)]
}

function trimChecked(
  s: string,
  mode: "both" | "start" | "end",
  c: Call
): string {
  work(c, s.length)
  if (Math.max(1, s.length) > c.budget.memoryLeft) {
    let start = 0
    let end = s.length
    if (mode !== "end") {
      while (start < end && /\s/.test(s[start]!)) {
        start += 1
      }
    }
    if (mode !== "start") {
      while (end > start && /\s/.test(s[end - 1]!)) {
        end -= 1
      }
    }
    ensureMemory(c, Math.max(1, end - start))
  }
  return alloc(
    c,
    mode === "both" ? s.trim() : mode === "start" ? s.trimStart() : s.trimEnd()
  )
}

function arr(c: Call, elements: readonly VMValue[]): VMArray {
  return makeArray(elements, c.budget, c.source, c.offset)
}

function typeError(c: Call, message: string): never {
  throw makeError("TYPE_ERROR", message, c.source, c.offset)
}

function rangeError(c: Call, message: string): never {
  throw makeError("RANGE_ERROR", message, c.source, c.offset)
}

function callback(c: Call, name: string): VMClosure {
  const fn = arg(c, 0)
  if (!isVMClosure(fn)) {
    return typeError(c, `${describe(fn)} is not a function (in ${name}).`)
  }
  return fn
}

function mathOf(c: Call, op: (n: number) => number): number {
  return op(num(c, arg(c, 0)))
}

function objectArg(c: Call, name: string): VMValue {
  const v = arg(c, 0)
  if (v === null || v === undefined) {
    return typeError(c, `${name} called on ${String(v)}.`)
  }
  return v
}

function callBuiltinImpl(name: string, c: Call): VMValue {
  switch (name) {
    case "Number":
      return c.args.length === 0 ? 0 : num(c, arg(c, 0))
    case "String": {
      if (c.args.length === 0) {
        return ""
      }
      const value = arg(c, 0)
      const text = str(c, value)
      return typeof value === "string" || isVMArray(value) || isVMRecord(value)
        ? text
        : alloc(c, text)
    }
    case "Boolean":
      return vmTruthy(arg(c, 0))
    case "isFinite":
      return Number.isFinite(num(c, arg(c, 0)))
    case "isNaN":
      return Number.isNaN(num(c, arg(c, 0)))
    case "parseFloat":
    case "Number.parseFloat": {
      const s = str(c, arg(c, 0))
      work(c, s.length)
      return Number.parseFloat(s)
    }
    case "parseInt":
    case "Number.parseInt": {
      const s = str(c, arg(c, 0))
      work(c, s.length)
      return Number.parseInt(s, optNum(c, arg(c, 1)))
    }
    case "Number.isFinite": {
      const v = arg(c, 0)
      return typeof v === "number" && Number.isFinite(v)
    }
    case "Number.isNaN": {
      const v = arg(c, 0)
      return typeof v === "number" && Number.isNaN(v)
    }
    case "Number.isInteger": {
      const v = arg(c, 0)
      return typeof v === "number" && Number.isInteger(v)
    }
    case "Number.isSafeInteger": {
      const v = arg(c, 0)
      return typeof v === "number" && Number.isSafeInteger(v)
    }
    case "Math.round":
      return mathOf(c, Math.round)
    case "Math.floor":
      return mathOf(c, Math.floor)
    case "Math.ceil":
      return mathOf(c, Math.ceil)
    case "Math.trunc":
      return mathOf(c, Math.trunc)
    case "Math.abs":
      return mathOf(c, Math.abs)
    case "Math.sign":
      return mathOf(c, Math.sign)
    case "Math.sqrt":
      return mathOf(c, Math.sqrt)
    case "Math.exp":
      return mathOf(c, Math.exp)
    case "Math.log":
      return mathOf(c, Math.log)
    case "Math.log2":
      return mathOf(c, Math.log2)
    case "Math.log10":
      return mathOf(c, Math.log10)
    case "Math.sin":
      return mathOf(c, Math.sin)
    case "Math.cos":
      return mathOf(c, Math.cos)
    case "Math.pow":
    case "Math.atan2": {
      const a = num(c, arg(c, 0))
      const b = num(c, arg(c, 1))
      return name === "Math.pow" ? Math.pow(a, b) : Math.atan2(a, b)
    }
    case "Math.min":
    case "Math.max": {
      c.budget.chargeFuel(c.args.length, c.source, c.offset)
      const isMin = name === "Math.min"
      let acc = isMin ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY
      for (let i = 0; i < c.args.length; i++) {
        const n = num(c, c.args[i])
        acc = isMin ? Math.min(acc, n) : Math.max(acc, n)
      }
      return acc
    }
    case "Array.isArray":
      return isVMArray(arg(c, 0))
    case "Array.from":
      return arrayFrom(c)
    case "Object.keys": {
      const entries = vmOwnEntries(
        objectArg(c, name),
        c.budget,
        c.source,
        c.offset
      )
      return arr(
        c,
        entries.map(([k]) => k)
      )
    }
    case "Object.values": {
      const entries = vmOwnEntries(
        objectArg(c, name),
        c.budget,
        c.source,
        c.offset
      )
      return arr(
        c,
        entries.map(([, v]) => v)
      )
    }
    case "Object.entries": {
      const entries = vmOwnEntries(
        objectArg(c, name),
        c.budget,
        c.source,
        c.offset
      )
      ensureMemory(c, entries.length * 4 + 1)
      return arr(
        c,
        entries.map(([k, v]) => arr(c, [k, v]))
      )
    }
    case "Object.fromEntries":
      return fromEntries(c)
    case "Object.hasOwn": {
      const target = objectArg(c, name)
      const key = vmToPropertyKey(arg(c, 1), c.budget, c.source, c.offset)
      if (key === "__proto__") {
        return false
      }
      if (isVMRecord(target)) {
        return vmHasProp(target, key, c.budget, c.source, c.offset)
      }
      if (isVMArray(target) || typeof target === "string") {
        if (key === "length") {
          return true
        }
        return isArrayIndexKey(key) && Number(key) < target.length
      }
      return false
    }
    default:
      throw makeError(
        "DISALLOWED_CALL",
        `"${escapeErrorIdent(name)}" is not an allowed builtin.`,
        c.source,
        c.offset
      )
  }
}

// Copies an array or reads an array-like record such as { length: 3 }.
function arrayFrom(c: Call): VMArray {
  const src = arg(c, 0)
  const fn = arg(c, 1)
  if (fn !== undefined && !isVMClosure(fn)) {
    return typeError(c, `${describe(fn)} is not a function (in Array.from).`)
  }
  let length: number
  let at: (i: number) => VMValue
  if (isVMArray(src)) {
    length = src.elements.length
    at = (i) => src.elements[i]
  } else if (isVMRecord(src)) {
    const n = num(c, src.get("length"))
    length = Number.isNaN(n)
      ? 0
      : Math.min(Math.max(Math.trunc(n), 0), 2 ** 53 - 1)
    at = (i) => src.get(String(i))
  } else {
    return typeError(
      c,
      "Array.from expects an array or an object such as { length: 3 }."
    )
  }
  ensureMemory(c, length + 1)
  c.budget.chargeMemory(1, c.source, c.offset)
  const out: VMValue[] = []
  for (let i = 0; i < length; i++) {
    c.budget.chargeFuel(1, c.source, c.offset)
    const item = fn === undefined ? at(i) : c.invoke(fn, [at(i), i], c.offset)
    c.budget.chargeMemory(1, c.source, c.offset)
    out.push(item)
  }
  return makeArray(out, c.budget, c.source, c.offset, length + 1)
}

function fromEntries(c: Call): VMValue {
  const src = arg(c, 0)
  if (!isVMArray(src)) {
    return typeError(c, "Object.fromEntries expects an array of entries.")
  }
  const builder = createRecordBuilder(c.budget, c.source, c.offset)
  for (const entry of src.elements) {
    c.budget.chargeFuel(1, c.source, c.offset)
    let key: VMValue
    let value: VMValue
    if (isVMArray(entry)) {
      key = entry.elements[0]
      value = entry.elements[1]
    } else if (isVMRecord(entry)) {
      key = entry.get("0")
      value = entry.get("1")
    } else {
      return typeError(
        c,
        `Iterator value ${describe(entry)} is not an entry object.`
      )
    }
    const k = vmToPropertyKey(key, c.budget, c.source, c.offset)
    addRecordEntry(builder, k, value, c.budget, c.source, c.offset)
  }
  return finalizeRecord(builder, c.budget, c.source, c.offset)
}

function callStringMethod(s: string, name: string, c: Call): VMValue {
  switch (name) {
    case "trim":
      return trimChecked(s, "both", c)
    case "trimStart":
      return trimChecked(s, "start", c)
    case "trimEnd":
      return trimChecked(s, "end", c)
    case "slice": {
      const [from, to] = sliceRange(c, s.length, arg(c, 0), arg(c, 1))
      const len = to - from
      work(c, len)
      ensureMemory(c, Math.max(1, len))
      return alloc(c, s.slice(from, to))
    }
    case "substring": {
      const len = s.length
      const start = Math.min(Math.max(toInt(c, arg(c, 0)), 0), len)
      const endArg = arg(c, 1)
      const end =
        endArg === undefined
          ? len
          : Math.min(Math.max(toInt(c, endArg), 0), len)
      const from = Math.min(start, end)
      const to = Math.max(start, end)
      work(c, to - from)
      ensureMemory(c, Math.max(1, to - from))
      return alloc(c, s.substring(from, to))
    }
    case "startsWith": {
      const search = str(c, arg(c, 0))
      work(c, search.length)
      return s.startsWith(search, optNum(c, arg(c, 1)))
    }
    case "endsWith": {
      const search = str(c, arg(c, 0))
      work(c, search.length)
      return s.endsWith(search, optNum(c, arg(c, 1)))
    }
    case "includes": {
      const search = str(c, arg(c, 0))
      work(
        c,
        Math.max(
          s.length + search.length,
          searchComparisons(s.length, search.length)
        )
      )
      return s.includes(search, optNum(c, arg(c, 1)))
    }
    case "indexOf": {
      const search = str(c, arg(c, 0))
      work(
        c,
        Math.max(
          s.length + search.length,
          searchComparisons(s.length, search.length)
        )
      )
      return s.indexOf(search, optNum(c, arg(c, 1)))
    }
    case "lastIndexOf": {
      const search = str(c, arg(c, 0))
      work(
        c,
        Math.max(
          s.length + search.length,
          searchComparisons(s.length, search.length)
        )
      )
      return s.lastIndexOf(search, optNum(c, arg(c, 1)))
    }
    case "split":
      return split(s, c)
    case "toLowerCase":
      return caseConvert(s, false, c)
    case "toUpperCase":
      return caseConvert(s, true, c)
    case "padStart":
    case "padEnd":
      return pad(s, name === "padStart", c)
    case "repeat":
      return repeat(s, c)
    case "at":
      return s.at(toInt(c, arg(c, 0)))
    case "charAt":
      return s.charAt(toInt(c, arg(c, 0)))
    case "replace":
    case "replaceAll":
      return replace(s, name === "replaceAll", c)
    case "toString":
      return s
    default:
      throw makeError(
        "DISALLOWED_METHOD",
        `String method "${escapeErrorIdent(name)}" is not allowed.`,
        c.source,
        c.offset
      )
  }
}

// Literal text, or a substitution tag: 0 is `$&`, 1 is `` $` ``, 2 is `$'`.
// With a string search there are no captures, so every other `$` is literal.
type Piece = string | number

function substitution(template: string, c: Call): Piece[] {
  work(c, template.length)
  const pieces: Piece[] = []
  let text = ""
  for (let i = 0; i < template.length; i++) {
    const next = template[i + 1]
    if (template[i] !== "$" || next === undefined || !"$&`'".includes(next)) {
      text += template[i]
    } else if (next === "$") {
      text += "$"
      i += 1
    } else {
      pieces.push(text, "&`'".indexOf(next))
      text = ""
      i += 1
    }
  }
  pieces.push(text)
  return pieces
}

// String-search replace and replaceAll. Sizes each replacement before building
// it, so `$\`` and callback results cannot outgrow the memory budget.
function replace(s: string, all: boolean, c: Call): string {
  const search = str(c, arg(c, 0))
  const replacer = arg(c, 1)
  const fn = isVMClosure(replacer) ? replacer : undefined
  const pieces = fn === undefined ? substitution(str(c, replacer), c) : []
  const m = search.length
  work(c, Math.max(s.length + m, searchComparisons(s.length, m)))
  const out: string[] = []
  let total = 0
  let end = 0
  let pos = s.indexOf(search)
  while (pos !== -1) {
    c.budget.chargeFuel(1 + pieces.length, c.source, c.offset)
    out.push(s.slice(end, pos))
    total += pos - end
    if (fn !== undefined) {
      const r = str(c, c.invoke(fn, [search, pos, s], c.offset))
      out.push(r)
      total += r.length
      ensureMemory(c, total)
    } else {
      const tail = pos + m
      for (const p of pieces) {
        total +=
          typeof p === "string"
            ? p.length
            : p === 0
              ? m
              : p === 1
                ? pos
                : s.length - tail
      }
      ensureMemory(c, total)
      for (const p of pieces) {
        out.push(
          typeof p === "string"
            ? p
            : p === 0
              ? search
              : p === 1
                ? s.slice(0, pos)
                : s.slice(tail)
        )
      }
    }
    end = pos + m
    const from = pos + Math.max(1, m)
    pos = all && from <= s.length ? s.indexOf(search, from) : -1
  }
  if (out.length === 0) {
    return s
  }
  out.push(s.slice(end))
  work(c, total + s.length - end)
  return alloc(c, out.join(""))
}

function split(s: string, c: Call): VMValue {
  const sepArg = arg(c, 0)
  const limArg = arg(c, 1)
  const limit = limArg === undefined ? 4294967295 : num(c, limArg) >>> 0
  if (limit === 0) {
    return arr(c, [])
  }
  if (sepArg === undefined) {
    return arr(c, [alloc(c, s)])
  }
  const sep = str(c, sepArg)
  work(c, Math.max(s.length, searchComparisons(s.length, sep.length)))
  const maxAllowed = Math.max(0, Math.floor((c.budget.memoryLeft - 1) / 2))
  const parts = s.split(sep, Math.min(limit, maxAllowed + 1))
  if (parts.length > maxAllowed) {
    throw makeError(
      "MEMORY_LIMIT",
      "Memory limit exceeded.",
      c.source,
      c.offset
    )
  }
  c.budget.chargeFuel(parts.length, c.source, c.offset)
  for (const part of parts) {
    c.budget.reserveString(part.length, c.source, c.offset)
  }
  return arr(c, parts)
}

function pad(s: string, start: boolean, c: Call): VMValue {
  const target = Math.min(
    Math.max(toInt(c, arg(c, 0)), 0),
    Number.MAX_SAFE_INTEGER
  )
  if (target <= s.length) {
    return s
  }
  const fillArg = arg(c, 1)
  const fill = fillArg === undefined ? " " : str(c, fillArg)
  if (fill === "") {
    return s
  }
  c.budget.reserveString(target, c.source, c.offset)
  work(c, target)
  return start ? s.padStart(target, fill) : s.padEnd(target, fill)
}

function repeat(s: string, c: Call): VMValue {
  const count = toInt(c, arg(c, 0))
  if (count < 0 || count === Number.POSITIVE_INFINITY) {
    return rangeError(c, `Invalid repeat count: ${String(count)}.`)
  }
  if (count === 0 || s.length === 0) {
    return ""
  }
  const len = s.length * count
  c.budget.reserveString(len, c.source, c.offset)
  work(c, len)
  return s.repeat(count)
}

function callArrayMethod(a: VMArray, name: string, c: Call): VMValue {
  const els = a.elements
  const { budget, invoke } = c
  switch (name) {
    case "map": {
      const fn = callback(c, name)
      budget.chargeMemory(1, c.source, c.offset)
      let reserved = 1
      const out: VMValue[] = []
      for (let i = 0; i < els.length; i++) {
        budget.chargeFuel(1, c.source, c.offset)
        const item = invoke(fn, [els[i], i, a], c.offset)
        budget.chargeMemory(1, c.source, c.offset)
        reserved += 1
        out.push(item)
      }
      return makeArray(out, budget, c.source, c.offset, reserved)
    }
    case "filter": {
      const fn = callback(c, name)
      budget.chargeMemory(1, c.source, c.offset)
      let reserved = 1
      const out: VMValue[] = []
      for (let i = 0; i < els.length; i++) {
        budget.chargeFuel(1, c.source, c.offset)
        if (vmTruthy(invoke(fn, [els[i], i, a], c.offset))) {
          budget.chargeMemory(1, c.source, c.offset)
          reserved += 1
          out.push(els[i])
        }
      }
      return makeArray(out, budget, c.source, c.offset, reserved)
    }
    case "flatMap": {
      const fn = callback(c, name)
      budget.chargeMemory(1, c.source, c.offset)
      let reserved = 1
      const out: VMValue[] = []
      for (let i = 0; i < els.length; i++) {
        budget.chargeFuel(1, c.source, c.offset)
        const item = invoke(fn, [els[i], i, a], c.offset)
        const items = isVMArray(item) ? item.elements : [item]
        budget.chargeFuel(items.length, c.source, c.offset)
        budget.chargeMemory(items.length, c.source, c.offset)
        reserved += items.length
        for (const x of items) {
          out.push(x)
        }
      }
      return makeArray(out, budget, c.source, c.offset, reserved)
    }
    case "find":
    case "findIndex":
    case "findLast":
    case "findLastIndex": {
      const fn = callback(c, name)
      const last = name.startsWith("findLast")
      for (let n = 0; n < els.length; n++) {
        const i = last ? els.length - 1 - n : n
        budget.chargeFuel(1, c.source, c.offset)
        if (vmTruthy(invoke(fn, [els[i], i, a], c.offset))) {
          return name.endsWith("Index") ? i : els[i]
        }
      }
      return name.endsWith("Index") ? -1 : undefined
    }
    case "some":
    case "every": {
      const fn = callback(c, name)
      const want = name === "some"
      for (let i = 0; i < els.length; i++) {
        budget.chargeFuel(1, c.source, c.offset)
        if (vmTruthy(invoke(fn, [els[i], i, a], c.offset)) === want) {
          return want
        }
      }
      return !want
    }
    case "includes":
      return arrayIncludes(els, c)
    case "indexOf":
      return arrayIndexOf(els, c)
    case "lastIndexOf":
      return arrayLastIndexOf(els, c)
    case "slice": {
      const [from, to] = sliceRange(c, els.length, arg(c, 0), arg(c, 1))
      const len = to - from
      budget.chargeFuel(1 + len, c.source, c.offset)
      ensureMemory(c, len + 1)
      return arr(c, els.slice(from, to))
    }
    case "concat": {
      let totalLen = els.length
      for (let i = 0; i < c.args.length; i++) {
        const extra = c.args[i]
        totalLen += isVMArray(extra) ? extra.length : 1
      }
      budget.chargeFuel(1 + totalLen, c.source, c.offset)
      if (totalLen + 1 > budget.memoryLeft) {
        throw makeError(
          "MEMORY_LIMIT",
          "Memory limit exceeded.",
          c.source,
          c.offset
        )
      }
      const out: VMValue[] = els.slice()
      for (let i = 0; i < c.args.length; i++) {
        const extra = c.args[i]
        if (isVMArray(extra)) {
          const items = extra.elements
          for (let j = 0; j < items.length; j++) {
            out.push(items[j]!)
          }
        } else {
          out.push(extra)
        }
      }
      return arr(c, out)
    }
    case "join": {
      const sepArg = arg(c, 0)
      const sep = sepArg === undefined ? "," : str(c, sepArg)
      return vmJoin(els, sep, budget, c.source, c.offset)
    }
    case "at":
      return els.at(toInt(c, arg(c, 0)))
    case "flat": {
      const depthArg = arg(c, 0)
      const depth = depthArg === undefined ? 1 : toInt(c, depthArg)
      const out: VMValue[] = []
      flatten(els, depth, out, c)
      return arr(c, out)
    }
    case "reduce":
      return reduce(a, c)
    case "toSorted":
      return toSorted(a, c)
    case "toReversed":
      budget.chargeFuel(1 + els.length, c.source, c.offset)
      ensureMemory(c, els.length + 1)
      return arr(c, els.slice().reverse())
    case "with": {
      const rel = toInt(c, arg(c, 0))
      const i = rel < 0 ? els.length + rel : rel
      if (i < 0 || i >= els.length) {
        return rangeError(c, `Invalid index: ${String(rel)}.`)
      }
      budget.chargeFuel(1 + els.length, c.source, c.offset)
      ensureMemory(c, els.length + 1)
      const out = els.slice()
      out[i] = arg(c, 1)
      return arr(c, out)
    }
    case "toSpliced": {
      const len = els.length
      const start = sliceIndex(toInt(c, arg(c, 0)), len)
      const skip =
        c.args.length === 0
          ? 0
          : c.args.length === 1
            ? len - start
            : Math.min(Math.max(toInt(c, arg(c, 1)), 0), len - start)
      const items = c.args.slice(2)
      const size = len - skip + items.length
      budget.chargeFuel(1 + size, c.source, c.offset)
      ensureMemory(c, size + 1)
      return arr(c, [
        ...els.slice(0, start),
        ...items,
        ...els.slice(start + skip),
      ])
    }
    default:
      throw makeError(
        "DISALLOWED_METHOD",
        `Array method "${escapeErrorIdent(name)}" is not allowed.`,
        c.source,
        c.offset
      )
  }
}

function arrayIncludes(els: readonly VMValue[], c: Call): boolean {
  c.budget.chargeFuel(1, c.source, c.offset)
  const len = els.length
  if (len === 0) {
    return false
  }
  const target = arg(c, 0)
  const n = toInt(c, arg(c, 1))
  if (n >= len) {
    return false
  }
  const start = n >= 0 ? n : Math.max(len + n, 0)
  const targetNaN = Number.isNaN(target)
  for (let i = start; i < len; i++) {
    c.budget.chargeFuel(1, c.source, c.offset)
    const el = els[i]
    if (
      (targetNaN && Number.isNaN(el)) ||
      vmStrictEquals(el, target, c.budget, c.source, c.offset)
    ) {
      return true
    }
  }
  return false
}

function arrayIndexOf(els: readonly VMValue[], c: Call): number {
  c.budget.chargeFuel(1, c.source, c.offset)
  const len = els.length
  if (len === 0) {
    return -1
  }
  const target = arg(c, 0)
  const n = toInt(c, arg(c, 1))
  if (n >= len) {
    return -1
  }
  const start = n >= 0 ? n : Math.max(len + n, 0)
  for (let i = start; i < len; i++) {
    c.budget.chargeFuel(1, c.source, c.offset)
    if (vmStrictEquals(els[i], target, c.budget, c.source, c.offset)) {
      return i
    }
  }
  return -1
}

function arrayLastIndexOf(els: readonly VMValue[], c: Call): number {
  c.budget.chargeFuel(1, c.source, c.offset)
  const len = els.length
  if (len === 0) {
    return -1
  }
  const target = arg(c, 0)
  const n = c.args.length < 2 ? len - 1 : toInt(c, arg(c, 1))
  const start = n >= 0 ? Math.min(n, len - 1) : len + n
  for (let i = start; i >= 0; i--) {
    c.budget.chargeFuel(1, c.source, c.offset)
    if (vmStrictEquals(els[i], target, c.budget, c.source, c.offset)) {
      return i
    }
  }
  return -1
}

function flatten(
  els: readonly VMValue[],
  depth: number,
  out: VMValue[],
  c: Call
): void {
  for (const el of els) {
    c.budget.chargeFuel(1, c.source, c.offset)
    if (depth > 0 && isVMArray(el)) {
      flatten(el.elements, depth - 1, out, c)
    } else {
      ensureMemory(c, out.length + 2)
      out.push(el)
    }
  }
}

function reduce(a: VMArray, c: Call): VMValue {
  const fn = callback(c, "reduce")
  const els = a.elements
  let i = 0
  let acc: VMValue
  if (c.args.length >= 2) {
    acc = c.args[1]
  } else {
    if (els.length === 0) {
      return typeError(c, "Reduce of empty array with no initial value.")
    }
    acc = els[0]
    i = 1
  }
  for (; i < els.length; i++) {
    c.budget.chargeFuel(1, c.source, c.offset)
    acc = c.invoke(fn, [acc, els[i], i, a], c.offset)
  }
  return acc
}

/** Stable top-down merge sort; takes the left item whenever `cmp <= 0`. */
function mergeSort<T>(items: readonly T[], cmp: (a: T, b: T) => number): T[] {
  if (items.length <= 1) {
    return items.slice()
  }
  const mid = items.length >>> 1
  const left = mergeSort(items.slice(0, mid), cmp)
  const right = mergeSort(items.slice(mid), cmp)
  const out: T[] = []
  let i = 0
  let j = 0
  while (i < left.length && j < right.length) {
    if (cmp(left[i]!, right[j]!) <= 0) {
      out.push(left[i]!)
      i += 1
    } else {
      out.push(right[j]!)
      j += 1
    }
  }
  while (i < left.length) {
    out.push(left[i]!)
    i += 1
  }
  while (j < right.length) {
    out.push(right[j]!)
    j += 1
  }
  return out
}

function toSorted(a: VMArray, c: Call): VMValue {
  const cmpArg = arg(c, 0)
  if (cmpArg !== undefined && !isVMClosure(cmpArg)) {
    return typeError(
      c,
      "The comparison function must be either a function or undefined."
    )
  }
  c.budget.chargeFuel(1 + a.length, c.source, c.offset)
  const reserved = a.length + 1
  c.budget.chargeMemory(reserved, c.source, c.offset)
  const defined: VMValue[] = []
  let undefinedCount = 0
  for (const el of a.elements) {
    if (el === undefined) {
      undefinedCount += 1
    } else {
      defined.push(el)
    }
  }
  let sorted: VMValue[]
  if (cmpArg === undefined) {
    const keyed = defined.map((v) => ({ v, k: str(c, v) }))
    sorted = mergeSort(keyed, (x, y) => {
      c.budget.chargeFuel(1, c.source, c.offset)
      return vmCompareStrings(x.k, y.k, c.budget, c.source, c.offset)
    }).map((x) => x.v)
  } else {
    sorted = mergeSort(defined, (x, y) => {
      c.budget.chargeFuel(1, c.source, c.offset)
      const r = num(c, c.invoke(cmpArg, [x, y], c.offset))
      return Number.isNaN(r) ? 0 : r
    })
  }
  for (let i = 0; i < undefinedCount; i++) {
    sorted.push(undefined)
  }
  return makeArray(sorted, c.budget, c.source, c.offset, reserved)
}

function callNumberMethod(n: number, name: string, c: Call): VMValue {
  const digits = arg(c, 0)
  if (name === "toFixed") {
    const f = toInt(c, digits)
    if (f < 0 || f > 100) {
      return rangeError(c, "toFixed() digits must be between 0 and 100.")
    }
    return alloc(c, n.toFixed(f))
  }
  const radix = digits === undefined ? 10 : toInt(c, digits)
  if (radix < 2 || radix > 36) {
    return rangeError(c, "toString() radix must be between 2 and 36.")
  }
  // Engines format fractions in other bases differently.
  if (radix !== 10 && Number.isFinite(n) && !Number.isInteger(n)) {
    return rangeError(c, "toString(radix) formats fractions only in base 10.")
  }
  return alloc(c, n.toString(radix))
}

/** Calls an allowlisted builtin function by its dotted name. */
function callBuiltin(
  name: string,
  args: readonly VMValue[],
  budget: Budget,
  invoke: InvokeFn,
  source?: DiagnosticSource,
  offset?: number
): VMValue {
  budget.chargeFuel(1, source, offset)
  return callBuiltinImpl(name, { args, budget, invoke, source, offset })
}

/** Calls an allowlisted string or array method on `receiver`. */
function callMethod(
  receiver: VMValue,
  name: string,
  args: readonly VMValue[],
  budget: Budget,
  invoke: InvokeFn,
  source?: DiagnosticSource,
  offset?: number
): VMValue {
  budget.chargeFuel(1, source, offset)
  const c: Call = { args, budget, invoke, source, offset }
  if (typeof receiver === "string") {
    return callStringMethod(receiver, name, c)
  }
  if (isVMArray(receiver)) {
    return callArrayMethod(receiver, name, c)
  }
  if (typeof receiver === "number" && NUMBER_METHOD_NAMES.has(name)) {
    return callNumberMethod(receiver, name, c)
  }
  if (typeof receiver === "boolean" && name === "toString") {
    return String(receiver)
  }
  throw makeError(
    "DISALLOWED_METHOD",
    `Method "${escapeErrorIdent(name)}" is not allowed on ${describe(receiver)}.`,
    source,
    offset
  )
}

export {
  ARRAY_METHOD_NAMES,
  BUILTIN_NAMES,
  callBuiltin,
  callMethod,
  hasBuiltin,
  hasMethod,
  methodHint,
  STRING_METHOD_NAMES,
}
export type { InvokeFn }
