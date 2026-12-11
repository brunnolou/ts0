import type { BoundModule } from "./ast.js"
import { createBudget, type Budget } from "./budget.js"
import {
  computeSpan,
  escapeErrorIdent,
  type DiagnosticSource,
  makeError,
  resolveLimits,
  spellingDistance,
  Ts0Error,
  type Arg,
  type CallResult,
  type CompileOptions,
  type Data,
  type HostFn,
  type ImportBinding,
  type ImportRef,
  type JsxCall,
  type JsxImports,
  type JsxSite,
  type Limits,
  type PreviewOptions,
  type Program,
  type ResolvedLimits,
  type SourceSpan,
  type Ts0ErrorCode,
} from "./errors.js"
import {
  addRecordEntry,
  createRecordBuilder,
  finalizeRecord,
  isVMArray,
  isVMClosure,
  isVMRecord,
  makeArray,
  valueDepth,
  valueTreeSize,
  vmRecordEntries,
  type VMArray,
  type VMRecord,
  type VMValue,
} from "./value.js"
import { evalModuleConsts, runBoundFn, type HostCallFn } from "./vm.js"
import {
  type Effect,
  type EffectContext,
  type AsyncCompileOptions,
  type TaskSignal,
} from "./task-types.js"

/** Validated, frozen capability snapshot captured once at compile time. */
type ImportSnapshot<F = HostFn> = {
  readonly allowed: ReadonlyMap<string, ReadonlySet<string>>
  readonly jsx?: JsxImports
  readonly resolve: (refs: readonly ImportRef[]) => readonly (F | undefined)[]
}

// Caches hold only deep-frozen Data produced by this engine (safe to share by identity).
const syncCache = {
  hostToVm: new WeakMap<object, VMArray | VMRecord>(),
  vmToHost: new WeakMap<VMArray | VMRecord, Data>(),
}
type ConversionCache = typeof syncCache

const jsxSites = new WeakMap<object, JsxSite>()

/** Whether this core instance can round-trip a container by identity. @experimental */
function isReusableData(
  value: unknown
): value is readonly Data[] | Readonly<Record<string, Data>> {
  return (
    typeof value === "object" && value !== null && syncCache.hostToVm.has(value)
  )
}

const COMPILE_OPTION_KEYS = [
  "jsx",
  "jsxCallSites",
  "limits",
  "implicitImports",
  "imports",
  "modules",
]
const LIMIT_KEYS = ["maxSourceLength", "maxFuel", "maxMemory"]
const ENTRIES_PER_FUEL = 16

class HostErrorBox {
  readonly inner: unknown
  constructor(inner: unknown) {
    this.inner = inner
  }
}

let activeGuest = false
let activeCallSource: DiagnosticSource | undefined
let activeCallOffset = 0
let activeSpan: SourceSpan | undefined

/** Returns the guest call site while a host import or effect is on the stack. @experimental */
function currentCallSpan(): SourceSpan | undefined {
  if (activeCallSource === undefined) {
    return undefined
  }
  return (activeSpan ??= Object.freeze(
    computeSpan(activeCallSource, activeCallOffset)
  ))
}

/** Fails fast if a host callback attempts re-entrant entry into ts0. */
function assertNotActiveGuest(): void {
  if (activeGuest) {
    throw new Ts0Error(
      "REENTRY_FORBIDDEN",
      "Re-entering ts0 during an active execution is forbidden."
    )
  }
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  if (
    typeof val !== "object" ||
    val === null ||
    Array.isArray(val) ||
    val === Object.prototype ||
    val === Array.prototype
  ) {
    return false
  }
  const proto = Object.getPrototypeOf(val)
  return proto === Object.prototype || proto === null
}

function assertPlainObjectSafe(
  val: unknown,
  code: Ts0ErrorCode,
  label: string,
  allowedKeys?: readonly string[]
): void {
  if (!isPlainObject(val)) {
    throw new Ts0Error(code, `${label} must be a plain object.`)
  }
  const keys = Reflect.ownKeys(val)
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]!
    if (typeof key === "symbol") {
      throw new Ts0Error(code, `${label} cannot contain symbol keys.`)
    }
    const desc = Object.getOwnPropertyDescriptor(val, key)
    if (
      desc?.enumerable &&
      allowedKeys !== undefined &&
      !allowedKeys.includes(key)
    ) {
      rejectUnknownKey(key, label, allowedKeys)
    }
    if (desc !== undefined && !Object.hasOwn(desc, "value")) {
      throw new Ts0Error(code, `${label} cannot use getters or setters.`)
    }
  }
}

function readOwnEnumerableValue(obj: object, key: string): unknown {
  const desc = Object.getOwnPropertyDescriptor(obj, key)
  if (desc !== undefined && desc.enumerable && Object.hasOwn(desc, "value")) {
    return desc.value
  }
  return undefined
}

function rejectUnknownKey(
  key: string,
  label: string,
  allowed: readonly string[]
): never {
  let nearest = allowed[0]!
  let distance = spellingDistance(key, nearest)
  for (const spelling of allowed.slice(1)) {
    const next = spellingDistance(key, spelling)
    if (next < distance) {
      nearest = spelling
      distance = next
    }
  }
  throw new Ts0Error(
    "INVALID_LIMIT",
    `Unknown ${label} field "${escapeErrorIdent(key)}". Did you mean "${nearest}"?`
  )
}

function assertString(value: unknown, label: string): asserts value is string {
  if (typeof value !== "string") {
    throw new Ts0Error("INVALID_INPUT", label + " must be a string.")
  }
}

/** Bound the registry before inspecting descriptors. Source strings are immutable. */
function snapshotModules(
  raw: unknown,
  host: ImportSnapshot["allowed"]
): ReadonlyMap<string, string> {
  if (!isPlainObject(raw)) {
    throw new Ts0Error("INVALID_INPUT", "modules must be a plain object.")
  }
  const keys = Reflect.ownKeys(raw)
  if (keys.length > 64) {
    throw new Ts0Error("SOURCE_LIMIT", "Supply at most 64 guest modules.")
  }
  const modules = new Map<string, string>()
  for (const key of keys) {
    if (
      typeof key !== "string" ||
      !key.length ||
      key.length > 256 ||
      key.includes("\0")
    ) {
      throw new Ts0Error(
        "INVALID_INPUT",
        "Module names must be nonempty strings of at most 256 characters without NUL."
      )
    }
    if (key === "__proto__") {
      throw new Ts0Error(
        "RESERVED_KEY",
        'Module name "__proto__" is forbidden.'
      )
    }
    const desc = Object.getOwnPropertyDescriptor(raw, key)!
    if (!Object.hasOwn(desc, "value")) {
      throw new Ts0Error(
        "INVALID_INPUT",
        "modules cannot use getters or setters."
      )
    }
    if (!desc.enumerable) {
      continue
    }
    if (typeof desc.value !== "string" || host.has(key)) {
      throw new Ts0Error(
        "INVALID_INPUT",
        `Guest module "${escapeErrorIdent(key)}" requires source text and a name distinct from host imports.`
      )
    }
    modules.set(key, desc.value)
  }
  return modules
}

/**
 * Validates and snapshots untrusted `compile()` source and options.
 */
function readCompileInputs(
  source: unknown,
  options?: CompileOptions
): {
  readonly source: string
  readonly modules?: ReadonlyMap<string, string>
  readonly limits: ResolvedLimits
  readonly imports: ImportSnapshot
  readonly implicit: ReadonlyMap<string, ImportBinding> | undefined
  readonly jsx: boolean
} {
  assertString(source, "source")

  let rawLimits: unknown
  let rawJsxCallSites: unknown
  let rawJsx: unknown
  let rawImplicit: unknown
  let rawModules: unknown
  let rawImports: CompileOptions["imports"]
  if (options !== undefined) {
    assertPlainObjectSafe(
      options,
      "INVALID_INPUT",
      "options",
      COMPILE_OPTION_KEYS
    )
    rawJsx = readOwnEnumerableValue(options, "jsx")
    rawJsxCallSites = readOwnEnumerableValue(options, "jsxCallSites")
    rawLimits = readOwnEnumerableValue(options, "limits")
    rawModules = readOwnEnumerableValue(options, "modules")
    rawImplicit = readOwnEnumerableValue(options, "implicitImports")
    rawImports = readOwnEnumerableValue(
      options,
      "imports"
    ) as CompileOptions["imports"]
  }
  if (rawJsx !== undefined && typeof rawJsx !== "boolean") {
    throw new Ts0Error("INVALID_INPUT", "options.jsx must be a boolean.")
  }

  if (rawJsxCallSites !== undefined && typeof rawJsxCallSites !== "boolean") {
    throw new Ts0Error(
      "INVALID_INPUT",
      "options.jsxCallSites must be a boolean."
    )
  }
  if (rawJsxCallSites === true && rawJsx !== true) {
    throw new Ts0Error("INVALID_INPUT", "options.jsxCallSites requires JSX.")
  }

  let cleanLimits: Limits | undefined
  if (rawLimits !== undefined) {
    assertPlainObjectSafe(rawLimits, "INVALID_LIMIT", "limits", LIMIT_KEYS)
    const obj = rawLimits as object
    cleanLimits = {
      maxSourceLength: readOwnEnumerableValue(obj, "maxSourceLength") as
        number | undefined,
      maxFuel: readOwnEnumerableValue(obj, "maxFuel") as number | undefined,
      maxMemory: readOwnEnumerableValue(obj, "maxMemory") as number | undefined,
    }
  }

  const limits = resolveLimits(cleanLimits)

  if (source.length > limits.maxSourceLength) {
    throw new Ts0Error(
      "SOURCE_LIMIT",
      `Source length ${source.length} exceeds limit of ${limits.maxSourceLength}.`
    )
  }

  const imports = snapshotImports<HostFn>(
    rawImports,
    rawJsx === true,
    rawJsxCallSites === true
  )
  const implicit = snapshotImplicitImports(rawImplicit, imports.allowed)
  const modules =
    rawModules === undefined
      ? undefined
      : snapshotModules(rawModules, imports.allowed)
  return { source, limits, imports, implicit, modules, jsx: rawJsx === true }
}

/**
 * Validates and snapshots untrusted `compilePreview()` source and options:
 * `compile()` options plus a JSX fallback element type.
 */
function readPreviewInputs(source: unknown, options?: PreviewOptions) {
  let rawFallback: unknown
  let compileOptions: Record<string, unknown> | undefined
  if (options !== undefined) {
    assertPlainObjectSafe(options, "INVALID_INPUT", "options", [
      ...COMPILE_OPTION_KEYS,
      "jsxFallback",
    ])
    rawFallback = readOwnEnumerableValue(options, "jsxFallback")
    compileOptions = {}
    for (const key of COMPILE_OPTION_KEYS) {
      compileOptions[key] = readOwnEnumerableValue(options, key)
    }
  }
  const inputs = readCompileInputs(source, compileOptions as CompileOptions)
  if (rawFallback !== undefined) {
    if (typeof rawFallback !== "string") {
      throw new Ts0Error(
        "INVALID_INPUT",
        "options.jsxFallback must be a string."
      )
    }
    if (!inputs.jsx) {
      throw new Ts0Error("INVALID_INPUT", "options.jsxFallback requires jsx.")
    }
  }
  return { ...inputs, jsxFallback: rawFallback as string | undefined }
}

/** Validates a primitive that `replaceLiteral()` writes into JSX source. */
function readLiteralValue(value: unknown): string | number | boolean | null {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  ) {
    return value
  }
  throw new Ts0Error(
    "INVALID_INPUT",
    "Expected a string, finite number, boolean or null."
  )
}

function isPromiseLike(val: unknown): boolean {
  if (typeof val !== "object" || val === null) {
    return false
  }
  if (val instanceof Promise) {
    return true
  }
  let cur: object | null = val
  while (cur !== null && cur !== Object.prototype) {
    const desc = Object.getOwnPropertyDescriptor(cur, "then")
    if (desc !== undefined) {
      return Object.hasOwn(desc, "value") && typeof desc.value === "function"
    }
    cur = Object.getPrototypeOf(cur)
  }
  return false
}

/**
 * Validates and snapshots host import capabilities into fresh `Map` and `Set`
 * structures so prototype lookups and later mutations cannot bypass grants.
 */
function snapshotImports<F>(
  rawImports?: Readonly<Record<string, Readonly<Record<string, F | string>>>>,
  jsx?: boolean,
  callSites = false
): ImportSnapshot<F> {
  const allowed = new Map<string, Set<string>>()
  const fnMap = new Map<string, Map<string, F>>()
  const jsxTypes = new Map<string, Map<string, string>>()

  if (rawImports !== undefined) {
    if (!isPlainObject(rawImports)) {
      throw new Ts0Error("INVALID_INPUT", "imports must be a plain object.")
    }

    const modKeys = Reflect.ownKeys(rawImports)
    for (let i = 0; i < modKeys.length; i++) {
      const modName = modKeys[i]!
      if (typeof modName === "symbol") {
        throw new Ts0Error(
          "INVALID_INPUT",
          "Symbol keys are not allowed in imports."
        )
      }
      if (modName === "__proto__") {
        throw new Ts0Error(
          "RESERVED_KEY",
          'Import module name "__proto__" is forbidden.'
        )
      }
      const modDesc = Object.getOwnPropertyDescriptor(rawImports, modName)
      if (modDesc === undefined) {
        continue
      }
      if (!Object.hasOwn(modDesc, "value")) {
        throw new Ts0Error(
          "INVALID_INPUT",
          "Getters and setters are not allowed in imports."
        )
      }
      if (!modDesc.enumerable) {
        continue
      }

      const modObj = modDesc.value
      if (!isPlainObject(modObj)) {
        throw new Ts0Error(
          "INVALID_INPUT",
          `Import module "${escapeErrorIdent(modName)}" must be a plain object.`
        )
      }

      const modAllowed = new Set<string>()
      const modFns = new Map<string, F>()
      let modJsxTypes: Map<string, string> | undefined
      const fnKeys = Reflect.ownKeys(modObj)
      for (let j = 0; j < fnKeys.length; j++) {
        const fnName = fnKeys[j]!
        if (typeof fnName === "symbol") {
          throw new Ts0Error(
            "INVALID_INPUT",
            "Symbol keys are not allowed in import modules."
          )
        }
        if (fnName === "__proto__") {
          throw new Ts0Error(
            "RESERVED_KEY",
            'Import name "__proto__" is forbidden.'
          )
        }
        const fnDesc = Object.getOwnPropertyDescriptor(modObj, fnName)
        if (fnDesc === undefined) {
          continue
        }
        if (!Object.hasOwn(fnDesc, "value")) {
          throw new Ts0Error(
            "INVALID_INPUT",
            "Getters and setters are not allowed in import modules."
          )
        }
        if (!fnDesc.enumerable) {
          continue
        }
        if (typeof fnDesc.value === "function") {
          modAllowed.add(fnName)
          modFns.set(fnName, fnDesc.value as F)
        } else if (typeof fnDesc.value === "string") {
          if (!jsx) {
            const name = `"${escapeErrorIdent(fnName)}" from "${escapeErrorIdent(modName)}"`
            throw new Ts0Error(
              "INVALID_INPUT",
              jsx === undefined
                ? `Effect ${name} must be a function.`
                : `JSX element type import ${name} requires options.jsx: true.`
            )
          }
          modAllowed.add(fnName)
          modJsxTypes ??= new Map()
          modJsxTypes.set(fnName, fnDesc.value)
        }
      }

      allowed.set(modName, modAllowed)
      fnMap.set(modName, modFns)
      if (modJsxTypes !== undefined) {
        jsxTypes.set(modName, modJsxTypes)
      }
    }
  }

  return Object.freeze({
    allowed,
    jsx: jsx ? { types: jsxTypes, callSites } : undefined,
    resolve(refs: readonly ImportRef[]): readonly (F | undefined)[] {
      return refs.map((ref) => fnMap.get(ref.module)?.get(ref.name))
    },
  })
}

function snapshotImplicitImports(
  raw: unknown,
  granted: ImportSnapshot["allowed"]
): ReadonlyMap<string, ImportBinding> | undefined {
  if (raw === undefined) {
    return undefined
  }
  assertPlainObjectSafe(raw, "INVALID_INPUT", "implicitImports")
  const bindings = new Map<string, ImportBinding>()
  for (const key of Reflect.ownKeys(raw as object)) {
    const module = key as string
    const allowed = granted.get(module)
    if (!module || module.includes("\0") || allowed === undefined) {
      throw new Ts0Error(
        "INVALID_INPUT",
        `Implicit import module "${escapeErrorIdent(module)}" is not granted.`
      )
    }
    const names = readOwnEnumerableValue(raw as object, module)
    if (
      !Array.isArray(names) ||
      Object.getPrototypeOf(names) !== Array.prototype ||
      Reflect.ownKeys(names).length !== names.length + 1
    ) {
      throw new Ts0Error(
        "INVALID_INPUT",
        "Implicit import names must be a dense array."
      )
    }
    for (let i = 0; i < names.length; i++) {
      const name = readOwnEnumerableValue(names, String(i))
      if (typeof name !== "string" || !name || !allowed.has(name)) {
        throw new Ts0Error(
          "INVALID_INPUT",
          `Implicit imports from "${escapeErrorIdent(module)}" must name granted imports.`
        )
      }
      const previous = bindings.get(name)
      if (previous !== undefined && previous.module !== module) {
        throw new Ts0Error(
          "INVALID_INPUT",
          `Implicit import "${escapeErrorIdent(name)}" is granted by multiple modules.`
        )
      }
      bindings.set(name, { kind: "import", module, imported: name })
    }
  }
  return bindings
}

function hostToVmValue(
  val: unknown,
  budget: Budget,
  depth: number,
  ancestors: Set<object>,
  allowUndefined: boolean,
  cache?: ConversionCache
): VMValue {
  if (val === null) {
    return null
  }
  if (val === undefined) {
    if (allowUndefined) {
      return undefined
    }
    throw new Ts0Error("UNSAFE_DATA", "Array elements cannot be undefined.")
  }

  const kind = typeof val
  if (kind === "boolean") {
    return val as boolean
  }
  if (kind === "number") {
    if (!Number.isFinite(val as number)) {
      throw new Ts0Error(
        "NON_FINITE_NUMBER",
        "Non-finite numbers cannot cross the ts0 boundary."
      )
    }
    return val as number
  }
  if (kind === "string") {
    budget.reserveString((val as string).length)
    return val as string
  }
  if (kind !== "object") {
    throw new Ts0Error(
      "UNSAFE_DATA",
      `Unsupported value of type "${kind}" cannot cross the ts0 boundary.`
    )
  }

  const obj = val as object
  if (isPromiseLike(obj)) {
    throw new Ts0Error(
      "PROMISE_FORBIDDEN",
      "Promises and thenables cannot cross the ts0 boundary."
    )
  }

  const cached = cache?.hostToVm.get(obj)
  if (cached !== undefined) {
    if (valueTreeSize(cached) > budget.maxMemory) {
      throw new Ts0Error("MEMORY_LIMIT", "Cached value exceeds memory limit.")
    }
    if (depth + valueDepth(cached) > budget.maxValueDepth) {
      throw new Ts0Error("DEPTH_LIMIT", "Value nesting exceeds maximum depth.")
    }
    budget.chargeMemory(1)
    return cached
  }

  if (ancestors.has(obj)) {
    throw new Ts0Error(
      "CYCLE_DETECTED",
      "Circular reference detected in host data."
    )
  }
  if (depth >= budget.maxValueDepth) {
    throw new Ts0Error("DEPTH_LIMIT", "Maximum value nesting depth exceeded.")
  }

  if (Array.isArray(obj)) {
    const len = obj.length
    const reserved = len + 1
    budget.chargeMemory(reserved)
    budget.chargeFuel(Math.ceil(len / ENTRIES_PER_FUEL))
    const ownKeys = Reflect.ownKeys(obj)
    if (ownKeys.length !== len + 1) {
      throw new Ts0Error(
        "UNSAFE_DATA",
        "Arrays must be dense with no extra properties or symbol keys."
      )
    }

    ancestors.add(obj)
    try {
      const elems: VMValue[] = []
      for (let i = 0; i < len; i++) {
        const desc = Object.getOwnPropertyDescriptor(obj, i)
        if (
          desc === undefined ||
          !Object.hasOwn(desc, "value") ||
          !desc.enumerable
        ) {
          throw new Ts0Error(
            "UNSAFE_DATA",
            "Array elements must be enumerable data properties."
          )
        }
        elems.push(
          hostToVmValue(desc.value, budget, depth + 1, ancestors, false, cache)
        )
      }
      return makeArray(elems, budget, undefined, undefined, reserved)
    } finally {
      ancestors.delete(obj)
    }
  }

  if (!isPlainObject(obj)) {
    throw new Ts0Error(
      "UNSAFE_DATA",
      "Only plain objects and arrays can cross the ts0 boundary."
    )
  }

  const keys = Reflect.ownKeys(obj)
  if (keys.length > budget.memoryLeft) {
    throw new Ts0Error("MEMORY_LIMIT", "Object key count exceeds memory limit.")
  }
  budget.chargeFuel(Math.ceil(keys.length / ENTRIES_PER_FUEL))

  ancestors.add(obj)
  try {
    const builder = createRecordBuilder(budget)
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i]!
      if (typeof key === "symbol") {
        throw new Ts0Error(
          "UNSAFE_DATA",
          "Symbol keys are not allowed on data objects."
        )
      }
      if (key === "__proto__") {
        throw new Ts0Error(
          "RESERVED_KEY",
          'Property key "__proto__" is forbidden.'
        )
      }
      const desc = Object.getOwnPropertyDescriptor(obj, key)
      if (desc === undefined) {
        continue
      }
      if (!Object.hasOwn(desc, "value")) {
        throw new Ts0Error(
          "UNSAFE_DATA",
          "Getters and setters are not allowed on data objects."
        )
      }
      if (!desc.enumerable) {
        continue
      }
      if (desc.value === undefined) {
        continue
      }
      addRecordEntry(builder, key, undefined, budget)
      const child = hostToVmValue(
        desc.value,
        budget,
        depth + 1,
        ancestors,
        false,
        cache
      )
      builder.values.set(key, child)
    }
    return finalizeRecord(builder, budget)
  } finally {
    ancestors.delete(obj)
  }
}

function freezeHostValue(
  vm: VMArray | VMRecord,
  host: Data[] | Record<string, Data>,
  cache: ConversionCache | undefined,
  subtreeClean: boolean
): Data {
  Object.freeze(host)
  if (cache) {
    cache.vmToHost.set(vm, host)
    if (subtreeClean) {
      cache.hostToVm.set(host, vm)
    }
  }
  return host
}

function canReverseCache(value: Data, cache: ConversionCache): boolean {
  return (
    value === null || typeof value !== "object" || cache.hostToVm.has(value)
  )
}

// One repair for a closure at any boundary. A guest result also says where.
const CLOSURE_MESSAGE = "Pass data, not a function"

/** Tag of a JSX descriptor: a type, props, children and no other field that survives conversion. */
function descriptorTag(value: VMValue): string | undefined {
  if (
    isVMRecord(value) &&
    isVMRecord(value.get("props")) &&
    isVMArray(value.get("children")) &&
    value.keys.filter((key) => value.get(key) !== undefined).length === 3
  ) {
    const tag = value.get("type")
    return typeof tag === "string" ? tag : undefined
  }
  return undefined
}

// The path from the root to a rejected value, outermost first, for the two
// data errors that unwind with one: a non-finite number and an undefined
// array element. Each conversion level adds its key as the error passes.
const dataPaths = new WeakMap<object, string>()

function dataError(
  code: "NON_FINITE_NUMBER" | "UNSAFE_DATA",
  message: string,
  source?: DiagnosticSource,
  offset?: number
): Ts0Error {
  const error = makeError(code, message, source, offset)
  dataPaths.set(error, "")
  return error
}

function unwindPath(
  error: unknown,
  parent: VMArray | VMRecord,
  key: string | number,
  depth: number
): never {
  let path = dataPaths.get(error as object)
  if (path === undefined) {
    throw error
  }
  const tag = descriptorTag(parent)
  path =
    tag !== undefined && (key === "props" || key === "children")
      ? path.replace(
          /^\w+/,
          (word) =>
            `<${escapeErrorIdent(tag)}> ${word === "field" ? "prop" : "child"}`
        )
      : (typeof key === "number"
          ? `index ${key}`
          : `field "${escapeErrorIdent(key)}"`) + (path && ", " + path)
  if (depth > 0) {
    dataPaths.set(error as object, path)
    throw error
  }
  const { code, message, span } = error as Ts0Error
  throw new Ts0Error(code, `${message.slice(0, -1)} at ${path}.`, span)
}

function vmToHostValue(
  val: VMValue,
  budget: Budget,
  depth: number,
  cache?: ConversionCache,
  source?: DiagnosticSource,
  offset?: number,
  jsxIdentity?: JsxImports
): Arg {
  if (
    val === null ||
    val === undefined ||
    typeof val === "boolean" ||
    typeof val === "string"
  ) {
    return val
  }

  if (typeof val === "number") {
    if (!Number.isFinite(val)) {
      throw dataError(
        "NON_FINITE_NUMBER",
        `Non-finite number ${val} cannot cross the ts0 boundary.`,
        source,
        offset
      )
    }
    return val
  }

  if (isVMClosure(val)) {
    throw makeError("UNSAFE_DATA", CLOSURE_MESSAGE + ".", source, offset)
  }

  const array = isVMArray(val)
  if (!array && !isVMRecord(val)) {
    throw makeError("INTERNAL_ERROR", "Unexpected VM value.", source, offset)
  }
  const jsxSite = jsxIdentity === undefined || array ? undefined : val.jsxSite
  if (jsxSite !== undefined && jsxSite.jsx === jsxIdentity) {
    source = jsxSite.source
    offset = jsxSite.offset
  }
  const cached = cache?.vmToHost.get(val)
  if (valueTreeSize(val) > budget.maxMemory) {
    throw makeError(
      "MEMORY_LIMIT",
      "Output value exceeds memory limit.",
      source,
      offset
    )
  }
  if (cached !== undefined) {
    budget.chargeMemory(1, source, offset)
    return cached
  }
  if (depth >= budget.maxValueDepth) {
    throw makeError(
      "DEPTH_LIMIT",
      "Output value exceeds maximum depth.",
      source,
      offset
    )
  }

  if (array) {
    const elems = val.elements
    budget.chargeMemory(1 + elems.length, source, offset)
    const out: Data[] = []
    let subtreeClean = true
    for (let i = 0; i < elems.length; i++) {
      let hostElem: Arg
      try {
        hostElem = vmToHostValue(
          elems[i],
          budget,
          depth + 1,
          cache,
          source,
          offset,
          jsxIdentity
        )
        if (hostElem === undefined) {
          throw dataError(
            "UNSAFE_DATA",
            "Array elements cannot be undefined.",
            source,
            offset
          )
        }
      } catch (error) {
        unwindPath(error, val, i, depth)
      }
      if (cache && subtreeClean && !canReverseCache(hostElem, cache)) {
        subtreeClean = false
      }
      out.push(hostElem)
    }
    return freezeHostValue(val, out, cache, subtreeClean)
  }

  const entries = vmRecordEntries(val)
  let memCost = 1
  for (let i = 0; i < entries.length; i++) {
    memCost += entries[i]![0].length + 1
  }
  budget.chargeMemory(memCost, source, offset)

  const out: Record<string, Data> = {}
  let subtreeClean = true
  for (let i = 0; i < entries.length; i++) {
    const [key, entryVal] = entries[i]!
    if (key === "__proto__") {
      throw makeError(
        "RESERVED_KEY",
        'Property key "__proto__" is forbidden.',
        source,
        offset
      )
    }
    let hostChild: Arg
    try {
      hostChild = vmToHostValue(
        entryVal,
        budget,
        depth + 1,
        cache,
        source,
        offset,
        jsxIdentity
      )
    } catch (error) {
      unwindPath(error, val, key, depth)
    }
    if (hostChild === undefined) {
      // Reverse caching an omitted undefined key would expose it on round-trip.
      subtreeClean = false
      continue
    }
    if (cache && subtreeClean && !canReverseCache(hostChild, cache)) {
      subtreeClean = false
    }
    Object.defineProperty(out, key, {
      value: hostChild,
      enumerable: true,
      writable: true,
      configurable: true,
    })
  }

  if (jsxSite !== undefined && !subtreeClean) {
    jsxSites.set(out, jsxSite)
  }
  return freezeHostValue(val, out, cache, subtreeClean)
}

/** Makes every transferable module value a cache hit from the first call. */
function cacheModuleData(
  values: readonly VMValue[],
  limits: ResolvedLimits,
  source: string,
  jsxIdentity: JsxImports | undefined
): void {
  // Each host container costs what initialization paid for its VM container,
  // plus at most one unit per entry for cached children. Use a separate ledger
  // so preparation never reduces the guest's budget.
  const budget = createBudget({ ...limits, maxMemory: 2 * limits.maxMemory })
  const uncacheable = new WeakSet<VMArray | VMRecord>()

  function cache(value: VMValue): boolean {
    if (value === null || typeof value !== "object") {
      return typeof value !== "number" || Number.isFinite(value)
    }
    if (isVMClosure(value)) {
      return false
    }
    if (syncCache.vmToHost.has(value)) {
      return true
    }
    if (uncacheable.has(value)) {
      return false
    }

    // Visit all children even if the parent cannot cross. An export can still
    // return or pass one of those children to an import on its own.
    let transferable = true
    if (isVMArray(value)) {
      for (const child of value.elements) {
        if (child === undefined || !cache(child)) {
          transferable = false
        }
      }
    } else {
      for (const key of value.keys) {
        if (!cache(value.get(key))) {
          transferable = false
        }
      }
    }
    if (transferable) {
      vmToHostValue(value, budget, 0, syncCache, source, undefined, jsxIdentity)
    } else {
      uncacheable.add(value)
    }
    return transferable
  }

  for (const value of values) {
    cache(value)
  }
}

function marshalCallArgs(
  args: readonly Arg[] | undefined,
  budget: Budget,
  cache?: ConversionCache
): readonly VMValue[] {
  if (args === undefined) {
    return []
  }
  if (!Array.isArray(args)) {
    throw new Ts0Error("INVALID_INPUT", "args must be an array.")
  }
  const len = args.length
  if (len > 0) {
    budget.chargeMemory(len)
    budget.chargeFuel(Math.ceil(len / ENTRIES_PER_FUEL))
  }
  const ownKeys = Reflect.ownKeys(args)
  if (ownKeys.length !== len + 1) {
    throw new Ts0Error(
      "UNSAFE_DATA",
      "args array must be dense with no extra properties or symbol keys."
    )
  }

  const ancestors = new Set<object>([args])
  const vmArgs: VMValue[] = []
  for (let i = 0; i < len; i++) {
    const desc = Object.getOwnPropertyDescriptor(args, i)
    if (
      desc === undefined ||
      !Object.hasOwn(desc, "value") ||
      !desc.enumerable
    ) {
      throw new Ts0Error(
        "UNSAFE_DATA",
        "args elements must be enumerable data properties."
      )
    }
    vmArgs.push(hostToVmValue(desc.value, budget, 0, ancestors, true, cache))
  }
  return vmArgs
}

function marshalHostArgs(
  vmArgs: readonly VMValue[],
  budget: Budget,
  source: DiagnosticSource,
  offset: number,
  cache?: ConversionCache,
  jsxIdentity?: JsxImports
): Arg[] {
  // Spread arguments can be long; keep host calls far below engine limits.
  if (vmArgs.length > 4_096) {
    throw makeError(
      "RANGE_ERROR",
      "A host call takes at most 4,096 arguments.",
      source,
      offset
    )
  }
  const args: Arg[] = []
  for (const arg of vmArgs) {
    args.push(vmToHostValue(arg, budget, 0, cache, source, offset, jsxIdentity))
  }
  return args
}

function applyHost<A extends readonly unknown[], R>(
  fn: (...args: A) => R,
  args: A
): R {
  return Reflect.apply(fn, undefined, args) as R
}

function invokeHost<A extends readonly unknown[], R>(
  fn: (...args: A) => R,
  args: A,
  source: DiagnosticSource,
  offset: number
): R {
  // A task effect may enter another program, so restore the outer call site.
  const outerSource = activeCallSource
  const outerOffset = activeCallOffset
  const outerSpan = activeSpan
  activeCallSource = source
  activeCallOffset = offset
  activeSpan = undefined
  try {
    return applyHost(fn, args)
  } catch (error) {
    throw new HostErrorBox(error)
  } finally {
    activeCallSource = outerSource
    activeCallOffset = outerOffset
    activeSpan = outerSpan
  }
}

function readHostResult(
  value: unknown,
  budget: Budget,
  source: DiagnosticSource,
  offset: number,
  cache?: ConversionCache
): VMValue {
  try {
    return hostToVmValue(value, budget, 0, new Set(), true, cache)
  } catch (error) {
    if (error instanceof Ts0Error && error.span === undefined) {
      throw makeError(error.code, error.message, source, offset)
    }
    throw error
  }
}

// The result's tree size was bounded before conversion. Revisit it in
// conversion order only when the boundary rejected a closure.
function closureHint(value: VMValue, parent?: VMValue): string {
  // The tag when `value` is the props of a JSX descriptor: a type, props and
  // children, and no other field that survives conversion.
  // Only the props record itself matches, so each parent is scanned at most once.
  const tag =
    isVMRecord(value) &&
    isVMRecord(parent) &&
    parent.get("props") === value &&
    descriptorTag(parent)
  for (const [field, child] of isVMRecord(value)
    ? vmRecordEntries(value)
    : isVMArray(value)
      ? Object.entries(value.elements)
      : []) {
    const hint = isVMClosure(child)
      ? isVMArray(value)
        ? ` at index ${field}`
        : typeof tag === "string"
          ? ` at <${escapeErrorIdent(tag)}> prop "${escapeErrorIdent(field)}", e.g. { type: "save" }`
          : ` at field "${escapeErrorIdent(field)}"`
      : closureHint(child, value)
    if (hint) {
      return hint
    }
  }
  return ""
}

function marshalResult(
  value: VMValue,
  budget: Budget,
  exportName: string,
  cache?: ConversionCache,
  source?: DiagnosticSource,
  jsxIdentity?: JsxImports
): Arg {
  try {
    if (isVMArray(value) || isVMRecord(value)) {
      // Reserve the expanded tree against the call ledger. The ledger keeps
      // the peak, and the graph copy below can use the same reservation.
      const size = valueTreeSize(value)
      budget.chargeMemory(size, source)
      budget.releaseMemory(size)
    }
    return vmToHostValue(
      value,
      budget,
      0,
      cache,
      source,
      undefined,
      jsxIdentity
    )
  } catch (error) {
    if (error instanceof Ts0Error) {
      const message =
        error.message === CLOSURE_MESSAGE + "."
          ? CLOSURE_MESSAGE + closureHint(value) + "."
          : `While converting the guest result of "${escapeErrorIdent(exportName)}": ${error.message}`
      throw new Ts0Error(error.code, message, error.span, "guest-result")
    }
    throw error
  }
}

/**
 * Evaluates module constants once under compile limits and returns an isolated
 * `Program` handle enforcing boundary marshaling, budgets, and re-entry guards.
 */
function createProgram(
  source: string,
  bound: BoundModule,
  limits: ResolvedLimits,
  snapshot: ImportSnapshot,
  modules: readonly string[]
): Program {
  assertNotActiveGuest()

  const resolvedHostFns = snapshot.resolve(bound.imports)
  const jsxIdentity = snapshot.jsx
  const compileBudget = createBudget(limits)

  let constValues: readonly VMValue[]
  activeGuest = true
  try {
    constValues = evalModuleConsts(source, bound, compileBudget)
    if (constValues.length > 0) {
      cacheModuleData(constValues, limits, source, jsxIdentity)
    }
  } catch (err) {
    if (err instanceof RangeError) {
      throw new Ts0Error(
        "STACK_OVERFLOW",
        "Maximum call stack exceeded during module initialization."
      )
    }
    throw err
  } finally {
    activeGuest = false
  }

  const exportsList = Object.freeze([...bound.exports])
  const importsList = Object.freeze(
    bound.imports.map((ref) =>
      Object.freeze({ module: ref.module, name: ref.name })
    )
  )

  function invoke<T>(
    exportName: string,
    args: readonly Arg[] | undefined,
    result: (value: Arg, budget: Budget) => T
  ): T {
    assertNotActiveGuest()
    if (typeof exportName !== "string") {
      throw new Ts0Error("INVALID_INPUT", "exportName must be a string.")
    }
    const fnId = bound.exportFnIds.get(exportName)
    if (fnId === undefined) {
      throw new Ts0Error(
        "MISSING_EXPORT",
        `Export "${escapeErrorIdent(exportName)}" does not exist.`
      )
    }

    const budget = createBudget(limits)

    const hostCall: HostCallFn = (
      importIndex,
      vmArgs,
      vmBudget,
      offset,
      source
    ) => {
      vmBudget.chargeFuel(1, source, offset)
      const hostFn = resolvedHostFns[importIndex]
      if (!hostFn) {
        throw makeError(
          "UNKNOWN_IMPORT",
          "Attempted to call an ungranted host import.",
          source,
          offset
        )
      }
      const hostArgs = marshalHostArgs(
        vmArgs,
        vmBudget,
        source,
        offset,
        syncCache,
        jsxIdentity
      )
      const hostResult = invokeHost(hostFn, hostArgs, source, offset)

      if (isPromiseLike(hostResult)) {
        throw makeError(
          "PROMISE_FORBIDDEN",
          "Host imports must be synchronous and cannot return a Promise.",
          source,
          offset
        )
      }
      return readHostResult(hostResult, vmBudget, source, offset, syncCache)
    }

    activeGuest = true
    try {
      const vmArgs = marshalCallArgs(args, budget, syncCache)
      const vmResult = runBoundFn(
        source,
        bound,
        constValues,
        fnId,
        vmArgs,
        hostCall,
        budget
      )
      return result(
        marshalResult(
          vmResult,
          budget,
          exportName,
          syncCache,
          source,
          jsxIdentity
        ),
        budget
      )
    } catch (err) {
      if (err instanceof HostErrorBox) {
        throw err.inner
      }
      if (err instanceof RangeError) {
        throw new Ts0Error("STACK_OVERFLOW", "Maximum call stack exceeded.")
      }
      throw err
    } finally {
      activeGuest = false
    }
  }

  return Object.freeze({
    modules: Object.freeze(modules),
    exports: exportsList,
    imports: importsList,
    jsxElementSpan(value: object) {
      const vm = syncCache.hostToVm.get(value)
      const site = isVMRecord(vm) ? vm.jsxSite : jsxSites.get(value)
      if (site === undefined || site.jsx !== jsxIdentity) {
        return undefined
      }
      const span = computeSpan(site.source, site.offset)
      if (site.call === undefined) {
        return Object.freeze(span)
      }
      const callSites: SourceSpan[] = []
      for (
        let call: JsxCall | undefined = site.call;
        call;
        call = call.parent
      ) {
        call.span ??= Object.freeze(computeSpan(call.source, call.offset))
        callSites.push(call.span)
      }
      return Object.freeze({ ...span, callSites: Object.freeze(callSites) })
    },
    call(exportName: string, args?: readonly Arg[]): Arg {
      return invoke(exportName, args, (value) => value)
    },
    callWithMetrics(exportName: string, args?: readonly Arg[]): CallResult {
      return invoke(exportName, args, (value, budget) => ({
        value,
        metrics: Object.freeze({
          fuelUsed: budget.fuelUsed,
          maxFuel: budget.maxFuel,
          peakMemory: budget.peakMemory,
          maxMemory: budget.maxMemory,
        }),
      }))
    },
  })
}

function taskTurn<T>(run: () => T): T {
  assertNotActiveGuest()
  activeGuest = true
  try {
    return run()
  } catch (error) {
    throw error instanceof HostErrorBox ? error.inner : error
  } finally {
    activeGuest = false
  }
}

function readOptions<T extends object>(options: T, keys: readonly string[]): T {
  assertPlainObjectSafe(options, "INVALID_INPUT", "task options", keys)
  return Object.fromEntries(
    keys.map((key) => [key, readOwnEnumerableValue(options, key)])
  ) as T
}

function readTaskCompile(source: string, raw?: AsyncCompileOptions) {
  const options =
    raw === undefined ? {} : readOptions(raw, ["effects", "limits", "jsx"])
  const { maxEffects = 1_024, ...limits } =
    options.limits === undefined
      ? {}
      : readOptions(options.limits, [...LIMIT_KEYS, "maxEffects"])
  if (
    !Number.isSafeInteger(maxEffects) ||
    maxEffects < 1 ||
    maxEffects > 10_000
  ) {
    throw new Ts0Error(
      "INVALID_LIMIT",
      "maxEffects must be an integer from 1 to 10000."
    )
  }
  const sync = readCompileInputs(source, { jsx: options.jsx, limits })
  return {
    limits: sync.limits,
    jsx: sync.jsx,
    maxEffects,
    effects: snapshotImports<Effect>(options.effects),
  }
}

function taskSignal(signal: TaskSignal | undefined): TaskSignal | undefined {
  if (
    signal !== undefined &&
    (signal === null ||
      typeof signal.aborted !== "boolean" ||
      typeof signal.addEventListener !== "function" ||
      typeof signal.removeEventListener !== "function")
  ) {
    throw new Ts0Error("INVALID_INPUT", "signal must be a host AbortSignal.")
  }
  return (
    signal && {
      get aborted() {
        return signal.aborted
      },
      get reason() {
        return signal.reason
      },
      addEventListener: signal.addEventListener.bind(signal),
      removeEventListener: signal.removeEventListener.bind(signal),
    }
  )
}

/** Resolves supplied capabilities here and exposes operations, never the handlers. */
function createTaskAdapter(
  source: string,
  bound: BoundModule,
  limits: ResolvedLimits,
  effects: ImportSnapshot<Effect>
) {
  const handlers = effects.resolve(bound.imports)
  return {
    prepare(
      index: number,
      args: readonly VMValue[],
      budget: Budget,
      offset: number
    ) {
      budget.chargeFuel(1, source, offset)
      const handler = handlers[index]
      if (handler === undefined) {
        throw makeError(
          "UNKNOWN_IMPORT",
          "The task effect is not granted.",
          source,
          offset
        )
      }
      const hostArgs = marshalHostArgs(args, budget, source, offset)
      return {
        args: hostArgs,
        // Runs outside a guest turn: the continuation is suspended, so the
        // effect may enter ts0 again.
        invoke: (context: EffectContext): ReturnType<Effect> => {
          try {
            return invokeHost(handler, [context, ...hostArgs], source, offset)
          } catch (error) {
            throw error instanceof HostErrorBox ? error.inner : error
          }
        },
        accept: (reply: unknown) =>
          readHostResult(reply, budget, source, offset),
      }
    },
    constValues: evalModuleConsts(source, bound, createBudget(limits)),
  }
}

function observeReply<T>(
  value: T | Promise<T>,
  accept: (value: T) => void,
  reject: (error: unknown) => void
): void {
  if (!(value instanceof Promise)) {
    accept(value)
    return
  }
  if (
    Object.getPrototypeOf(value) !== Promise.prototype ||
    Object.hasOwn(value, "constructor")
  ) {
    throw new Ts0Error(
      "UNSAFE_DATA",
      "Return plain data or an ordinary native promise from this realm."
    )
  }
  Promise.prototype.then.call(value, accept, reject)
}

export {
  assertString,
  applyHost,
  assertNotActiveGuest,
  createProgram,
  createTaskAdapter,
  currentCallSpan,
  isReusableData,
  marshalCallArgs,
  marshalResult,
  observeReply,
  readCompileInputs,
  readLiteralValue,
  readPreviewInputs,
  readOptions,
  readTaskCompile,
  snapshotImports,
  taskSignal,
  taskTurn,
}
export type { ImportSnapshot }
