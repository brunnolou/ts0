import {
  type DiagnosticSource,
  escapeErrorIdent,
  makeError,
  type JsxSite,
} from "./errors.js"
import type { Budget } from "./budget.js"

/** Primitive guest values. */
type VMScalar = undefined | null | boolean | number | string

/** Every value a guest program can observe. */
type VMValue = VMScalar | VMArray | VMRecord | VMClosure

const SEAL: unique symbol = Symbol("ts0.value-seal")

function checkSeal(seal: symbol): void {
  if (seal !== SEAL) {
    throw makeError(
      "INTERNAL_ERROR",
      "VM values cannot be constructed directly."
    )
  }
}

/** Immutable guest array with precomputed tree size and depth. */
class VMArray {
  readonly #elements: readonly VMValue[]
  readonly #treeSize: number
  readonly #depth: number

  constructor(
    seal: symbol,
    elements: readonly VMValue[],
    treeSize: number,
    depth: number
  ) {
    checkSeal(seal)
    this.#elements = elements
    this.#treeSize = treeSize
    this.#depth = depth
    Object.freeze(this)
  }

  get elements(): readonly VMValue[] {
    return this.#elements
  }

  get length(): number {
    return this.#elements.length
  }

  get treeSize(): number {
    return this.#treeSize
  }

  get depth(): number {
    return this.#depth
  }
}

/** Immutable guest record with JS-compatible own-key order. */
class VMRecord {
  readonly #keys: readonly string[]
  readonly #values: ReadonlyMap<string, VMValue>
  readonly #treeSize: number
  readonly #depth: number
  readonly #jsxSite: JsxSite | undefined

  constructor(
    seal: symbol,
    keys: readonly string[],
    values: ReadonlyMap<string, VMValue>,
    treeSize: number,
    depth: number,
    jsxSite?: JsxSite
  ) {
    checkSeal(seal)
    this.#keys = keys
    this.#values = values
    this.#treeSize = treeSize
    this.#depth = depth
    this.#jsxSite = jsxSite
    Object.freeze(this)
  }

  get keys(): readonly string[] {
    return this.#keys
  }

  get size(): number {
    return this.#keys.length
  }

  get treeSize(): number {
    return this.#treeSize
  }

  get depth(): number {
    return this.#depth
  }

  get jsxSite(): JsxSite | undefined {
    return this.#jsxSite
  }

  has(key: string): boolean {
    return this.#values.has(key)
  }

  get(key: string): VMValue {
    return this.#values.get(key)
  }
}

/** Guest function value: a bound function id or builtin name plus captured cells. */
/** `captured` is set once a closure holds the cell. */
type SlotCell = { value: VMValue; initialized: boolean; captured?: true }

const EMPTY_CAPTURES: readonly SlotCell[] = Object.freeze([])

class VMClosure {
  readonly #fnId: number
  readonly #captures: readonly SlotCell[]
  readonly #builtinName: string | undefined

  constructor(
    seal: symbol,
    fnId: number,
    captures: readonly SlotCell[],
    builtinName?: string
  ) {
    checkSeal(seal)
    this.#fnId = fnId
    this.#captures = captures
    this.#builtinName = builtinName
    Object.freeze(this)
  }

  get fnId(): number {
    return this.#fnId
  }

  get captures(): readonly SlotCell[] {
    return this.#captures
  }

  get builtinName(): string | undefined {
    return this.#builtinName
  }

  get treeSize(): number {
    return 1
  }

  get depth(): number {
    return 1
  }
}

function isVMArray(v: unknown): v is VMArray {
  return v instanceof VMArray
}

function isVMRecord(v: unknown): v is VMRecord {
  return v instanceof VMRecord
}

function isVMClosure(v: unknown): v is VMClosure {
  return v instanceof VMClosure
}

/** Size of the value as a tree; shared children count once per reference. */
function valueTreeSize(v: VMValue): number {
  if (typeof v === "string") {
    return 1 + v.length
  }
  if (v instanceof VMArray || v instanceof VMRecord || v instanceof VMClosure) {
    return v.treeSize
  }
  return 1
}

/** Nesting depth: scalars are 0, containers are 1 + deepest child. */
function valueDepth(v: VMValue): number {
  if (v instanceof VMArray || v instanceof VMRecord || v instanceof VMClosure) {
    return v.depth
  }
  return 0
}

function describe(v: VMValue): string {
  if (v === null) {
    return "null"
  }
  if (v instanceof VMArray) {
    return "array"
  }
  if (v instanceof VMRecord) {
    return "object"
  }
  if (v instanceof VMClosure) {
    return "function"
  }
  return typeof v
}

/** Canonical array-index key: "0", "1", ... up to 2^32 - 2. */
function isArrayIndexKey(key: string): boolean {
  if (key.length === 0 || key.length > 10) {
    return false
  }
  if (!/^(?:0|[1-9][0-9]*)$/.test(key)) {
    return false
  }
  return Number(key) <= 4294967294
}

function checkBounds(
  depth: number,
  treeSize: number,
  budget: Budget,
  source?: DiagnosticSource,
  offset?: number
): void {
  if (depth > budget.maxValueDepth) {
    throw makeError(
      "DEPTH_LIMIT",
      `Value nesting exceeds ${budget.maxValueDepth} levels.`,
      source,
      offset
    )
  }
  if (treeSize > budget.maxMemory) {
    throw makeError(
      "MEMORY_LIMIT",
      "Value tree size exceeds the memory limit.",
      source,
      offset
    )
  }
}

/** Builds an immutable array, enforcing depth, tree size and memory. */
function makeArray(
  elements: readonly VMValue[],
  budget: Budget,
  source?: DiagnosticSource,
  offset?: number,
  precharged = 0
): VMArray {
  let depth = 0
  let treeSize = 1
  for (const el of elements) {
    const d = valueDepth(el)
    if (d > depth) {
      depth = d
    }
    treeSize += valueTreeSize(el)
  }
  checkBounds(depth + 1, treeSize, budget, source, offset)
  const cost = 1 + elements.length
  if (cost > precharged) {
    budget.chargeMemory(cost - precharged, source, offset)
  }
  return new VMArray(SEAL, Object.freeze(elements.slice()), treeSize, depth + 1)
}

type RecordBuilder = {
  readonly values: Map<string, VMValue>
  keyCost: number
}

function createRecordBuilder(
  budget: Budget,
  source?: DiagnosticSource,
  offset?: number
): RecordBuilder {
  budget.chargeMemory(1, source, offset)
  return { values: new Map(), keyCost: 1 }
}

function addRecordEntry(
  builder: RecordBuilder,
  key: string,
  value: VMValue,
  budget: Budget,
  source?: DiagnosticSource,
  offset?: number
): void {
  if (typeof key !== "string") {
    throw makeError(
      "INTERNAL_ERROR",
      "Record keys must be strings.",
      source,
      offset
    )
  }
  if (key === "__proto__") {
    throw makeError(
      "RESERVED_KEY",
      'The key "__proto__" is reserved.',
      source,
      offset
    )
  }
  chargeStringScan(key.length, budget, source, offset)
  if (!builder.values.has(key)) {
    const cost = 1 + key.length
    budget.chargeMemory(cost, source, offset)
    builder.keyCost += cost
  }
  builder.values.set(key, value)
}

function finalizeRecord(
  builder: RecordBuilder,
  budget: Budget,
  source?: DiagnosticSource,
  offset?: number,
  jsxSite?: JsxSite
): VMRecord {
  const { values } = builder
  const indexKeys: string[] = []
  const namedKeys: string[] = []
  for (const key of values.keys()) {
    if (isArrayIndexKey(key)) {
      indexKeys.push(key)
    } else {
      namedKeys.push(key)
    }
  }
  indexKeys.sort((a, b) => Number(a) - Number(b))
  const keys = Object.freeze([...indexKeys, ...namedKeys])
  let depth = 0
  let treeSize = 1
  for (const key of keys) {
    const value = values.get(key)
    const d = valueDepth(value)
    if (d > depth) {
      depth = d
    }
    treeSize += 1 + key.length + valueTreeSize(value)
  }
  checkBounds(depth + 1, treeSize, budget, source, offset)
  return new VMRecord(SEAL, keys, values, treeSize, depth + 1, jsxSite)
}

/** Builds an immutable record; later duplicate keys overwrite earlier values. */
function makeRecord(
  entries: Iterable<readonly [string, VMValue]>,
  budget: Budget,
  source?: DiagnosticSource,
  offset?: number
): VMRecord {
  const builder = createRecordBuilder(budget, source, offset)
  for (const [key, value] of entries) {
    addRecordEntry(builder, key, value, budget, source, offset)
  }
  return finalizeRecord(builder, budget, source, offset)
}

/** Creates a closure value; captures are copied and frozen. */
function makeClosure(fnId: number, captures: readonly SlotCell[]): VMClosure {
  return new VMClosure(SEAL, fnId, Object.freeze(captures.slice()))
}

/** Creates a first-class closure wrapper for an allowlisted builtin function. */
function makeBuiltinClosure(name: string): VMClosure {
  return new VMClosure(SEAL, -1, EMPTY_CAPTURES, name)
}

function vmTypeof(v: VMValue): string {
  if (v === null || v instanceof VMArray || v instanceof VMRecord) {
    return "object"
  }
  if (v instanceof VMClosure) {
    return "function"
  }
  return typeof v
}

function vmTruthy(v: VMValue): boolean {
  if (v instanceof VMArray || v instanceof VMRecord || v instanceof VMClosure) {
    return true
  }
  return Boolean(v)
}

/** Charges proportional fuel (1 per 16 chars) before linear string scans/hashes. */
function chargeStringScan(
  len: number,
  budget?: Budget,
  source?: DiagnosticSource,
  offset?: number
): void {
  const cost = Math.floor(len / 16)
  if (budget !== undefined && cost > 0) {
    budget.chargeFuel(cost, source, offset)
  }
}

/** JS `ToNumber`, including `[]` -> 0 and `[x]` -> ToNumber(String(x)). */
function vmToNumber(
  v: VMValue,
  budget?: Budget,
  source?: DiagnosticSource,
  offset?: number
): number {
  if (typeof v === "number") {
    return v
  }
  if (typeof v === "string") {
    if (budget !== undefined && v.length > 0) {
      budget.chargeFuel(Math.ceil(v.length / 16), source, offset)
    }
    return Number(v)
  }
  if (typeof v === "boolean") {
    return v ? 1 : 0
  }
  if (v === null) {
    return 0
  }
  if (v === undefined) {
    return Number.NaN
  }
  if (v instanceof VMArray) {
    if (v.length === 0) {
      return 0
    }
    if (v.length > 1) {
      return Number.NaN
    }
    const only = v.elements[0]
    if (only === null || only === undefined) {
      return 0
    }
    if (only instanceof VMArray) {
      if (budget !== undefined) {
        budget.chargeFuel(1, source, offset)
      }
      return vmToNumber(only, budget, source, offset)
    }
    if (only instanceof VMRecord || only instanceof VMClosure) {
      return Number.NaN
    }
    const text = typeof only === "string" ? only : String(only)
    if (budget !== undefined && text.length > 0) {
      budget.chargeFuel(Math.ceil(text.length / 16), source, offset)
    }
    return Number(text)
  }
  return Number.NaN
}

function scalarToString(v: VMScalar): string {
  if (typeof v === "string") {
    return v
  }
  return String(v)
}

function joinInto(
  elements: readonly VMValue[],
  sep: string,
  budget: Budget,
  state: { total: number },
  source?: DiagnosticSource,
  offset?: number
): string {
  const parts: string[] = []
  for (let i = 0; i < elements.length; i++) {
    budget.chargeFuel(1, source, offset)
    const el = elements[i]
    let piece: string
    if (el === null || el === undefined) {
      piece = ""
    } else if (el instanceof VMArray) {
      piece = joinInto(el.elements, ",", budget, state, source, offset)
    } else if (el instanceof VMRecord) {
      piece = "[object Object]"
    } else if (el instanceof VMClosure) {
      throw makeError(
        "TYPE_ERROR",
        "Cannot convert a function to a string.",
        source,
        offset
      )
    } else {
      piece = scalarToString(el)
    }
    state.total += piece.length + (i > 0 ? sep.length : 0)
    if (state.total > budget.memoryLeft) {
      throw makeError("MEMORY_LIMIT", "Memory limit exceeded.", source, offset)
    }
    parts.push(piece)
  }
  return parts.join(sep)
}

/** `Array.prototype.join` semantics with incremental memory checks. */
function vmJoin(
  elements: readonly VMValue[],
  sep: string,
  budget: Budget,
  source?: DiagnosticSource,
  offset?: number
): string {
  const out = joinInto(elements, sep, budget, { total: 0 }, source, offset)
  budget.reserveString(out.length, source, offset)
  return out
}

/** JS `ToString`; functions are rejected instead of exposing source text. */
function vmToString(
  v: VMValue,
  budget: Budget,
  source?: DiagnosticSource,
  offset?: number
): string {
  if (v instanceof VMArray) {
    return vmJoin(v.elements, ",", budget, source, offset)
  }
  if (v instanceof VMRecord) {
    return "[object Object]"
  }
  if (v instanceof VMClosure) {
    throw makeError(
      "TYPE_ERROR",
      "Cannot convert a function to a string.",
      source,
      offset
    )
  }
  return scalarToString(v)
}

/** JS `ToPrimitive` (default hint) for guest values. */
function vmToPrimitive(
  v: VMValue,
  budget: Budget,
  source?: DiagnosticSource,
  offset?: number
): VMScalar {
  if (v instanceof VMArray || v instanceof VMRecord || v instanceof VMClosure) {
    return vmToString(v, budget, source, offset)
  }
  return v
}

/**
 * Implicit conversions in `+`, templates and arithmetic accept only strings,
 * numbers and booleans; any other operand fails closed instead of turning
 * into "[object Object]", "undefined" or NaN.
 */
function vmOperand(
  v: VMValue,
  label: string,
  source?: DiagnosticSource,
  offset?: number
): VMScalar {
  if (typeof v !== "object" && v !== undefined) {
    return v
  }
  throw makeError(
    "TYPE_ERROR",
    `${label} got ${
      v instanceof VMRecord
        ? `a record; use one of its fields: ${v.keys.slice(0, 8).map(escapeErrorIdent).join(", ") || "none"}.`
        : v instanceof VMArray
          ? "an array; use .join() or one of its items."
          : v instanceof VMClosure
            ? "a function; call it."
            : `${v}; check the value or give a default with ??.`
    }`,
    source,
    offset
  )
}

/** JS `ToPropertyKey`. */
function vmToPropertyKey(
  v: VMValue,
  budget: Budget,
  source?: DiagnosticSource,
  offset?: number
): string {
  if (typeof v === "string") {
    return v
  }
  if (typeof v === "number") {
    return String(v)
  }
  return vmToString(v, budget, source, offset)
}

function vmStrictEquals(
  a: VMValue,
  b: VMValue,
  budget?: Budget,
  source?: DiagnosticSource,
  offset?: number
): boolean {
  if (typeof a === "string" && typeof b === "string") {
    if (a.length !== b.length) {
      return false
    }
    chargeStringScan(a.length, budget, source, offset)
    return a === b
  }
  if (a === b) {
    return true
  }
  return (
    a instanceof VMClosure &&
    b instanceof VMClosure &&
    a.builtinName !== undefined &&
    a.builtinName === b.builtinName
  )
}

/** Lexicographic UTF-16 comparison with proportional fuel for potentially scanned prefix. */
function vmCompareStrings(
  a: string,
  b: string,
  budget: Budget,
  source?: DiagnosticSource,
  offset?: number
): -1 | 0 | 1 {
  chargeStringScan(Math.min(a.length, b.length), budget, source, offset)
  return a < b ? -1 : a > b ? 1 : 0
}

/** JS `==` semantics over guest values. */
function vmLooseEquals(
  a: VMValue,
  b: VMValue,
  budget: Budget,
  source?: DiagnosticSource,
  offset?: number
): boolean {
  if (a === null || a === undefined) {
    return b === null || b === undefined
  }
  if (b === null || b === undefined) {
    return false
  }
  const aObj = typeof a === "object"
  const bObj = typeof b === "object"
  if (aObj && bObj) {
    return vmStrictEquals(a, b, budget, source, offset)
  }
  if (!aObj && !bObj && typeof a === typeof b) {
    return vmStrictEquals(a, b, budget, source, offset)
  }
  if (typeof a === "boolean") {
    return vmLooseEquals(a ? 1 : 0, b, budget, source, offset)
  }
  if (typeof b === "boolean") {
    return vmLooseEquals(a, b ? 1 : 0, budget, source, offset)
  }
  if (typeof a === "number" && typeof b === "string") {
    return a === vmToNumber(b, budget, source, offset)
  }
  if (typeof a === "string" && typeof b === "number") {
    return vmToNumber(a, budget, source, offset) === b
  }
  if (aObj) {
    if (a instanceof VMClosure) {
      return false
    }
    return vmLooseEquals(
      vmToPrimitive(a, budget, source, offset),
      b,
      budget,
      source,
      offset
    )
  }
  if (b instanceof VMClosure) {
    return false
  }
  return vmLooseEquals(
    a,
    vmToPrimitive(b, budget, source, offset),
    budget,
    source,
    offset
  )
}

/** `detail` is trusted text that names the nullish expression. */
function nullishRead(
  obj: null | undefined,
  prop: string,
  source?: DiagnosticSource,
  offset?: number,
  detail = ""
): never {
  throw makeError(
    "TYPE_ERROR",
    `Cannot read properties of ${String(obj)} (${detail}reading '${escapeErrorIdent(prop)}').`,
    source,
    offset
  )
}

/** Reads an own property; prototypes are never consulted. */
function vmGetProp(
  obj: VMValue,
  prop: string,
  budget: Budget,
  source?: DiagnosticSource,
  offset?: number
): VMValue {
  if (obj === null || obj === undefined) {
    return nullishRead(obj, prop, source, offset)
  }
  if (prop === "__proto__") {
    return undefined
  }
  if (typeof obj === "string") {
    if (prop === "length") {
      return obj.length
    }
    if (isArrayIndexKey(prop)) {
      const i = Number(prop)
      return i < obj.length ? obj.charAt(i) : undefined
    }
    return undefined
  }
  if (obj instanceof VMArray) {
    if (prop === "length") {
      return obj.length
    }
    if (isArrayIndexKey(prop)) {
      const i = Number(prop)
      return i < obj.length ? obj.elements[i] : undefined
    }
    return undefined
  }
  if (obj instanceof VMRecord) {
    chargeStringScan(prop.length, budget, source, offset)
    return obj.get(prop)
  }
  return undefined
}

/** Reads `obj[key]` with a fast path for integer indexes. */
function vmGetIndex(
  obj: VMValue,
  key: VMValue,
  budget: Budget,
  source?: DiagnosticSource,
  offset?: number
): VMValue {
  if (obj === null || obj === undefined) {
    const name =
      typeof key === "string" || typeof key === "number" ? String(key) : "?"
    return nullishRead(obj, name, source, offset)
  }
  if (
    typeof key === "number" &&
    Number.isInteger(key) &&
    key >= 0 &&
    (typeof obj === "string" || obj instanceof VMArray)
  ) {
    if (key >= obj.length) {
      return undefined
    }
    return typeof obj === "string" ? obj.charAt(key) : obj.elements[key]
  }
  return vmGetProp(
    obj,
    vmToPropertyKey(key, budget, source, offset),
    budget,
    source,
    offset
  )
}

function vmHasProp(
  rec: VMRecord,
  key: string,
  budget?: Budget,
  source?: DiagnosticSource,
  offset?: number
): boolean {
  chargeStringScan(key.length, budget, source, offset)
  return rec.has(key)
}

function vmRecordKeys(rec: VMRecord): readonly string[] {
  return rec.keys
}

function vmRecordValues(rec: VMRecord): readonly VMValue[] {
  return rec.keys.map((k) => rec.get(k))
}

function vmRecordEntries(
  rec: VMRecord
): readonly (readonly [string, VMValue])[] {
  return rec.keys.map((k) => [k, rec.get(k)] as const)
}

function requireEntriesMemory(
  count: number,
  maxOmitted: number,
  budget: Budget,
  source?: DiagnosticSource,
  offset?: number
): void {
  if (count - maxOmitted > budget.memoryLeft) {
    throw makeError("MEMORY_LIMIT", "Memory limit exceeded.", source, offset)
  }
}

/** Visits own enumerable entries in JS key order without allocating tuples. */
function forEachOwnEntry(
  v: VMValue,
  budget: Budget,
  visit: (key: string, value: VMValue) => void,
  source?: DiagnosticSource,
  offset?: number
): void {
  if (v instanceof VMRecord) {
    budget.chargeFuel(v.size, source, offset)
    for (const key of v.keys) {
      visit(key, v.get(key))
    }
    return
  }
  if (v instanceof VMArray) {
    budget.chargeFuel(v.length, source, offset)
    for (let i = 0; i < v.elements.length; i++) {
      visit(String(i), v.elements[i])
    }
    return
  }
  if (typeof v === "string") {
    budget.chargeFuel(v.length, source, offset)
    for (let i = 0; i < v.length; i++) {
      visit(String(i), v.charAt(i))
    }
  }
}

/**
 * Own enumerable entries as JS `Object.entries` would see them:
 * records, array indexes, string indexes; other values have none.
 */
function vmOwnEntries(
  v: VMValue,
  budget: Budget,
  source?: DiagnosticSource,
  offset?: number,
  maxOmitted = 0
): readonly (readonly [string, VMValue])[] {
  if (v instanceof VMRecord) {
    budget.chargeFuel(v.size, source, offset)
    requireEntriesMemory(v.size, maxOmitted, budget, source, offset)
    return vmRecordEntries(v)
  }
  if (v instanceof VMArray) {
    budget.chargeFuel(v.length, source, offset)
    requireEntriesMemory(v.length, maxOmitted, budget, source, offset)
    return v.elements.map((el, i) => [String(i), el] as const)
  }
  if (typeof v === "string") {
    budget.chargeFuel(v.length, source, offset)
    requireEntriesMemory(v.length, maxOmitted, budget, source, offset)
    const out: (readonly [string, VMValue])[] = []
    for (let i = 0; i < v.length; i++) {
      out.push([String(i), v.charAt(i)])
    }
    return out
  }
  return []
}

/** Object rest: a new record without `omittedKeys`. */
function vmRecordRest(
  rec: VMRecord,
  omittedKeys: readonly string[],
  budget: Budget,
  source?: DiagnosticSource,
  offset?: number
): VMRecord {
  for (let i = 0; i < omittedKeys.length; i++) {
    chargeStringScan(omittedKeys[i]!.length, budget, source, offset)
  }
  const omit = new Set(omittedKeys)
  budget.chargeFuel(rec.size, source, offset)
  const builder = createRecordBuilder(budget, source, offset)
  for (const key of rec.keys) {
    chargeStringScan(key.length, budget, source, offset)
    if (!omit.has(key)) {
      addRecordEntry(builder, key, rec.get(key), budget, source, offset)
    }
  }
  return finalizeRecord(builder, budget, source, offset)
}

export {
  addRecordEntry,
  createRecordBuilder,
  describe,
  finalizeRecord,
  forEachOwnEntry,
  isArrayIndexKey,
  isVMArray,
  isVMClosure,
  isVMRecord,
  makeArray,
  makeBuiltinClosure,
  makeClosure,
  makeRecord,
  nullishRead,
  valueDepth,
  valueTreeSize,
  vmCompareStrings,
  vmGetIndex,
  vmGetProp,
  vmHasProp,
  vmJoin,
  vmLooseEquals,
  vmOwnEntries,
  vmRecordEntries,
  vmRecordKeys,
  vmRecordRest,
  vmRecordValues,
  vmStrictEquals,
  vmOperand,
  vmToNumber,
  vmToPrimitive,
  vmToPropertyKey,
  vmToString,
  vmTruthy,
  vmTypeof,
}
export type {
  RecordBuilder,
  SlotCell,
  VMArray,
  VMClosure,
  VMRecord,
  VMScalar,
  VMValue,
}
