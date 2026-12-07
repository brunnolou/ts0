import {
  compile,
  isReusableData,
  Ts0Error,
  type Arg,
  type Data,
  type HostFn,
  type Limits,
} from "@ts0/core"
import { compilePreview, declarationPrefixLength } from "@ts0/core/source"
import {
  CatalogError,
  catalogErrorNodes,
  catalogs,
  elementSources,
  TsxSectionError,
  withAbort,
  type AcceptedSlot,
  type CatalogConfig,
  type Catalog,
  type CompiledTsxView,
  type CompileTsxOptions,
  type RenderErrorInfo,
  type StatelessTsxView,
  type ValidatedTreeNode,
  type RenderResult,
} from "./types.js"

type ViewSource = {
  source: string
  catalog: object
  moduleSources?: ReadonlyMap<string, string>
}

function snapshotModuleSources(
  names: readonly string[],
  raw: CompileTsxOptions["modules"]
): ReadonlyMap<string, string> | undefined {
  if (names.length === 0 || raw === undefined) {
    return undefined
  }
  const sources = new Map<string, string>()
  for (const name of names) {
    const desc = Object.getOwnPropertyDescriptor(raw, name)
    if (desc?.enumerable && typeof desc.value === "string") {
      sources.set(name, desc.value)
    }
  }
  return sources
}

function sameModuleSources(
  snapshot: ReadonlyMap<string, string> | undefined,
  current: CompileTsxOptions["modules"]
): boolean {
  if (snapshot === undefined || snapshot.size === 0) {
    return true
  }
  if (typeof current !== "object" || current === null) {
    return false
  }
  for (const [name, text] of snapshot) {
    const desc = Object.getOwnPropertyDescriptor(current, name)
    if (
      desc === undefined ||
      !desc.enumerable ||
      !Object.hasOwn(desc, "value") ||
      desc.value !== text
    ) {
      return false
    }
  }
  return true
}

// Keep the unparsed prop data for revalidation across a serialization boundary.
const treeSources = new WeakMap<object, { raw: Data; origin: ViewSource }>()
const viewSources = new WeakMap<
  object,
  { origin: ViewSource; render: (data: Arg, state?: Data) => unknown }
>()

const renderFailure: RenderErrorInfo = Object.freeze({
  code: "RENDER_ERROR",
  category: "runtime",
  message: "Could not render the TSX view.",
})

class HostRenderError extends Error {
  constructor(cause: unknown) {
    super(renderFailure.message, { cause })
  }
}

function originalRenderError(error: unknown): unknown {
  return error instanceof HostRenderError ? error.cause : error
}

function guardHostCallback<T>(call: () => T): T {
  try {
    return call()
  } catch (error) {
    if (isRenderDiagnostic(error) && !isThenable(error)) {
      throw new HostRenderError(error)
    }
    throw error
  }
}

function guardImports(
  module: Readonly<Record<string, HostFn | string>>
): Readonly<Record<string, HostFn | string>> {
  if (
    typeof module !== "object" ||
    module === null ||
    Array.isArray(module) ||
    module === Object.prototype
  ) {
    return module
  }
  const prototype = Object.getPrototypeOf(module)
  if (prototype !== Object.prototype && prototype !== null) {
    return module
  }
  const descriptors = Object.getOwnPropertyDescriptors(module)
  for (const descriptor of Object.values(descriptors)) {
    const fn = descriptor.value as HostFn | string | undefined
    if (descriptor.enumerable && typeof fn === "function") {
      descriptor.value = (...args: Arg[]) =>
        guardHostCallback(() => fn(...args))
    }
  }
  // Keep the original descriptor shape so core can validate the capability map.
  return Object.create(prototype, descriptors)
}

function validateCatalogTree<C extends CatalogConfig>(
  catalog: Catalog<C>,
  raw: unknown
): ValidatedTreeNode<C> {
  return catalogs.has(catalog)
    ? catalog.validateTree(raw)
    : guardHostCallback(() => catalog.validateTree(raw))
}

function renderView<C extends CatalogConfig>(
  view: CompiledTsxView<C>,
  data: Arg,
  state?: Data
): ValidatedTreeNode<C> {
  const render = viewSources.get(view)?.render
  return render === undefined
    ? guardHostCallback(() =>
        view.initialState === undefined
          ? view.render(data)
          : view.render(data, state!)
      )
    : (render(data, state) as ValidatedTreeNode<C>)
}

// Core has already checked the expanded size and structure of this value.
function canonicalState(value: Arg): Data {
  if (value === undefined) {
    throw new Ts0Error("UNSAFE_DATA", "Guest state must be a JSON value.")
  }
  if (value !== null && typeof value === "object") {
    if (Array.isArray(value)) {
      const items: Data[] = []
      for (let i = 0; i < value.length; i++) {
        items.push(canonicalState(value[i]))
      }
      return Object.freeze(items)
    }
    return Object.freeze(
      Object.fromEntries(
        Object.entries(value)
          .filter(([, child]) => child !== undefined)
          .map(([key, child]) => [key, canonicalState(child)])
      )
    )
  }
  return value === 0 ? 0 : value
}

function serializeTree(tree: ValidatedTreeNode): Data {
  if (tree === null || typeof tree === "string") {
    return tree
  }
  const origin = treeSources.get(tree)
  if (origin === undefined) {
    throw new CatalogError("UNSAFE_TREE", "Expected a compiled view's tree.")
  }
  return origin.raw
}

function compileTsxView<C extends CatalogConfig>(
  source: string,
  options: CompileTsxOptions<C>
): CompiledTsxView<C> {
  return compileView(source, options)
}

// A streamed frame compiles with the catalog's inert element types only, never
// with `extraImports`, so a preview never calls the host. `pending` is the
// element type of an unresolved tag. A frame's view is never returned.
function compileView<C extends CatalogConfig>(
  source: string,
  options: CompileTsxOptions<C>,
  frame?: { readonly pending?: string }
): CompiledTsxView<C> {
  const { catalog } = options
  const exportName = options.exportName ?? "View"
  const names: string[] = []
  for (const [name, descriptor] of Object.entries(
    Object.getOwnPropertyDescriptors(catalog.imports)
  )) {
    if (!descriptor.enumerable) {
      continue
    }
    if (typeof descriptor.value !== "string") {
      throw new CatalogError(
        "INVALID_CATALOG_INPUT",
        "Catalog imports must be JSX tag types."
      )
    }
    if (/^[A-Z][\w$]*$/.test(name)) {
      names.push(name)
    }
  }
  const imports = {
    ...(frame === undefined ? options.extraImports : undefined),
    [catalog.module]: catalog.imports,
  }
  for (const name of Object.keys(imports)) {
    if (name !== catalog.module) {
      imports[name] = guardImports(imports[name]!)
    }
  }
  const compileOptions = {
    modules: options.modules,
    jsx: true,
    jsxCallSites: frame === undefined && options.jsxCallSites,
    imports,
    implicitImports:
      options.autoImport !== false && names.length > 0
        ? { [catalog.module]: names }
        : undefined,
    limits: options.limits,
  }
  const program =
    frame === undefined
      ? compile(source, compileOptions)
      : compilePreview(source, {
          ...compileOptions,
          jsxFallback: frame.pending,
        })
  const hasInitializer = program.exports.includes("initialState")
  const hasReducer = program.exports.includes("reducer")
  if (hasInitializer !== hasReducer) {
    const missing = hasInitializer ? "reducer" : "initialState"
    throw new Ts0Error(
      "MISSING_EXPORT",
      `A stateful view must export "${missing}".`
    )
  }
  if (!program.exports.includes(exportName)) {
    throw new Ts0Error(
      "MISSING_EXPORT",
      `No TSX view named "${exportName}" is exported.`
    )
  }
  if (hasReducer) {
    const referenced = program.imports.find(
      ({ module }) => module !== catalog.module
    )
    if (referenced !== undefined) {
      throw new Ts0Error(
        "UNKNOWN_IMPORT",
        `A stateful view cannot use "${referenced.name}" from "${referenced.module}".`
      )
    }
  }
  const origin: ViewSource = {
    source,
    catalog,
    moduleSources: snapshotModuleSources(program.modules, options.modules),
  }
  function admit(raw: Arg): ValidatedTreeNode<C> {
    try {
      const tree = validateCatalogTree(catalog, raw)
      if (tree !== null && typeof tree === "object" && raw !== undefined) {
        treeSources.set(tree, { raw, origin })
      }
      return tree
    } catch (error) {
      if (error instanceof CatalogError && error.span === undefined) {
        for (const node of catalogErrorNodes.get(error) ?? []) {
          let span = program.jsxElementSpan(node)
          if (span !== undefined) {
            if (span.callSites !== undefined) {
              const { callSites, ...definition } = span
              span = Object.freeze(definition)
            }
            throw new CatalogError(error.code, error.message, span)
          }
        }
      }
      throw error
    }
  }
  const metadata = {
    exports: program.exports,
    modules: program.modules,
    imports: program.imports,
    exportName,
  }
  const maxMemory = options.limits?.maxMemory
  let validator: ReturnType<typeof compile> | undefined
  function viewArgs(data?: Arg, state?: Data): Arg[] {
    if (hasReducer) {
      if (state === undefined) {
        throw new Ts0Error(
          "INVALID_INPUT",
          "A stateful view requires an explicit state."
        )
      }
      return [data, state]
    }
    return data === undefined ? [] : [data]
  }
  function render(data?: Arg, state?: Data): ValidatedTreeNode<C> {
    return admit(program.call(exportName, viewArgs(data, state)))
  }
  function direct<T>(run: () => T): T {
    try {
      return run()
    } catch (error) {
      throw originalRenderError(error)
    }
  }
  function renderDirect(data?: Arg, state?: Data): ValidatedTreeNode<C> {
    return direct(() => render(data, state))
  }
  function renderWithMetrics(data?: Arg, state?: Data): RenderResult<C> {
    return direct(() => {
      const { value, metrics } = program.callWithMetrics(
        exportName,
        viewArgs(data, state)
      )
      return Object.freeze({ tree: admit(value), metrics })
    })
  }
  function sourceOf(node: ValidatedTreeNode) {
    const raw =
      node !== null && typeof node === "object"
        ? elementSources.get(node)
        : undefined
    return raw === undefined ? undefined : program.jsxElementSpan(raw)
  }
  const view: CompiledTsxView<C> = hasReducer
    ? {
        ...metadata,
        sourceOf,
        initialState(data) {
          return canonicalState(program.call("initialState", [data]))
        },
        reducer(state, action) {
          return canonicalState(program.call("reducer", [state, action]))
        },
        restoreState(state) {
          // Canonicalize the snapshot produced by the engine's boundary.
          validator ??= compile("export const check = (state) => state", {
            limits: { maxMemory },
          })
          return canonicalState(validator.call("check", [state as Arg]))
        },
        render(data, state) {
          return renderDirect(data, state)
        },
        renderWithMetrics(data, state) {
          return renderWithMetrics(data, state)
        },
      }
    : {
        ...metadata,
        sourceOf,
        render(data) {
          return renderDirect(data)
        },
        renderWithMetrics(data) {
          return renderWithMetrics(data)
        },
      }
  viewSources.set(view, { origin, render })
  return Object.freeze(view)
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  if (
    (typeof value !== "object" || value === null) &&
    typeof value !== "function"
  ) {
    return false
  }
  try {
    return typeof (value as Partial<PromiseLike<unknown>>).then === "function"
  } catch {
    return false
  }
}

type Suspension = {
  settled?: { repeatError: unknown }
  readonly waiters: Set<() => void>
  readonly wakeable: Promise<void>
}

const suspensions = new WeakMap<PromiseLike<unknown>, Suspension>()

function getSuspension(thenable: PromiseLike<unknown>): Suspension {
  const observed = suspensions.get(thenable)
  if (observed !== undefined) {
    return observed
  }
  const settle = (repeatError: Error) => {
    suspension.settled = { repeatError }
    for (const wake of suspension.waiters) {
      wake()
    }
    suspension.waiters.clear()
  }
  const wakeable = new Promise<void>((resolve, reject) => {
    thenable.then(() => resolve(), reject)
  }).then(
    () => settle(fulfilledThenable),
    (error: unknown) => settle(new HostRenderError(error))
  )
  const suspension: Suspension = { waiters: new Set(), wakeable }
  suspensions.set(thenable, suspension)
  return suspension
}

// Each evaluation has its own fuel, so this bounds the total work of one call.
const MAX_SUSPENSIONS = 64

type RenderSuspensions = {
  readonly count: number
  readonly pending?: Suspension
}

function evaluateWithSuspense<T>(
  evaluate: () => T,
  previous: RenderSuspensions | undefined,
  save: (suspensions: RenderSuspensions) => void
): T {
  if (previous !== undefined && previous.count > MAX_SUSPENSIONS) {
    throw suspensionLimit
  }
  const pending = previous?.pending
  try {
    return evaluate()
  } catch (error) {
    if (!isThenable(error)) {
      throw error
    }
    const suspension = getSuspension(error)
    if (suspension.settled !== undefined) {
      throw suspension.settled.repeatError
    }
    if (pending === suspension) {
      throw suspension.wakeable
    }
    const count = (previous?.count ?? 0) + 1
    if (count > MAX_SUSPENSIONS) {
      save({ count })
      throw suspensionLimit
    }
    save({ count, pending: suspension })
    throw suspension.wakeable
  }
}

function evaluateUntilSettled<T>(
  evaluate: () => T,
  signal?: AbortSignal,
  inputChangeSignal?: () => AbortSignal | undefined
): T | Promise<T> {
  async function retry(
    thenable: PromiseLike<unknown>,
    inputChange: AbortSignal | undefined
  ): Promise<T> {
    let suspended = 1
    for (;;) {
      const suspension = getSuspension(thenable)
      if (suspension.settled !== undefined) {
        throw suspension.settled.repeatError
      }
      if (suspended > MAX_SUSPENSIONS) {
        throw suspensionLimit
      }
      let wake: (() => void) | undefined
      try {
        await withAbort(
          signal,
          () =>
            new Promise<void>((resolve) => {
              if (inputChange?.aborted) {
                resolve()
              } else {
                wake = () => resolve()
                suspension.waiters.add(wake)
                inputChange?.addEventListener("abort", wake, { once: true })
              }
            })
        )
      } finally {
        if (wake !== undefined) {
          suspension.waiters.delete(wake)
          inputChange?.removeEventListener("abort", wake)
        }
      }
      signal?.throwIfAborted()
      inputChange = inputChangeSignal?.()
      try {
        return evaluate()
      } catch (error) {
        if (!isThenable(error)) {
          throw error
        }
        // An input change can wake the view on the same pending thenable.
        if (error !== thenable) {
          suspended++
        }
        thenable = error
      }
    }
  }
  signal?.throwIfAborted()
  const inputChange = inputChangeSignal?.()
  try {
    return evaluate()
  } catch (error) {
    if (!isThenable(error)) {
      throw error
    }
    return retry(error, inputChange)
  }
}

function evaluateSlot<C extends CatalogConfig>(
  id: string,
  source: string,
  options: CompileTsxOptions<C>,
  data: Arg,
  signal?: AbortSignal
): AcceptedSlot<C> | Promise<AcceptedSlot<C>> {
  let view: StatelessTsxView<C> | undefined
  return evaluateUntilSettled(() => {
    view ??= requireStatelessSection(id, compileTsxView(source, options))
    return { view, tree: renderView(view, data) }
  }, signal)
}

function tsxPrefixLength(source: string, limits?: Limits): number {
  return declarationPrefixLength(source, { jsx: true, limits })
}

function requireStatelessSection<C extends CatalogConfig>(
  id: string,
  view: CompiledTsxView<C>
): StatelessTsxView<C> {
  if (view.initialState !== undefined) {
    throw new TsxSectionError(
      "STATEFUL_SECTION",
      id,
      "A TSX section cannot export a guest reducer."
    )
  }
  return view
}

function isRenderDiagnostic(
  error: unknown
): error is Ts0Error | TsxSectionError | CatalogError {
  return (
    error instanceof Ts0Error ||
    error instanceof TsxSectionError ||
    error instanceof CatalogError
  )
}

function formatRenderError(error: unknown): RenderErrorInfo {
  if (error === fulfilledThenable) {
    return { ...renderFailure, message: fulfilledThenable.message }
  }
  if (error === suspensionLimit || error === mountLimit) {
    return {
      code: "SUSPENSION_LIMIT",
      category: "limit",
      message:
        error === mountLimit ? mountLimit.message : suspensionLimit.message,
    }
  }
  if (isRenderDiagnostic(error)) {
    const { code, message, span } = error
    const category =
      error instanceof CatalogError
        ? code.endsWith("_LIMIT")
          ? "limit"
          : "catalog"
        : error.category
    return {
      code,
      category,
      message,
      ...(span && { span }),
      ...(error instanceof Ts0Error && error.phase && { phase: error.phase }),
    }
  }
  return renderFailure
}

const fulfilledThenable = new Error(
  "The view threw an already fulfilled thenable."
)

const mountLimit = new Error(
  `Already tracking ${MAX_SUSPENSIONS} unfinished initial renders with scalar data for this view.`
)

const suspensionLimit = new Error(
  `The view suspended more than ${MAX_SUSPENSIONS} times. Load the data before rendering or batch the keys.`
)

export {
  compileTsxView,
  compileView,
  evaluateSlot,
  evaluateUntilSettled,
  evaluateWithSuspense,
  formatRenderError,
  isThenable,
  isReusableData,
  MAX_SUSPENSIONS,
  mountLimit,
  originalRenderError,
  requireStatelessSection,
  renderFailure,
  renderView,
  sameModuleSources,
  serializeTree,
  treeSources,
  tsxPrefixLength,
  validateCatalogTree,
  viewSources,
}
export type { RenderSuspensions }
