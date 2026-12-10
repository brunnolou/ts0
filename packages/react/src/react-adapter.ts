import {
  createElement,
  Fragment,
  Suspense,
  useCallback,
  useEffect,
  useInsertionEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import type { ReactNode } from "react"
import { bindAction, checkTagProps } from "./catalog.js"
import {
  compileTsxView,
  evaluateUntilSettled,
  evaluateWithSuspense,
  formatRenderError,
  isThenable,
  MAX_SUSPENSIONS,
  mountLimit,
  originalRenderError,
  requireStatelessSection,
  renderView,
  serializeTree,
  treeSources,
  validateCatalogTree,
  viewSources,
  type RenderSuspensions,
} from "./compile-view.js"
import {
  evaluateSections,
  formatStreamError,
  sectionByteLimit,
} from "./stream.js"
import {
  CatalogError,
  isJsxKey,
  validateSlotIds,
  type Action,
  type CatalogConfig,
  type CatalogRegistry,
  type CatalogRenderOptions,
  type CompileTsxOptions,
  type DispatchOrigin,
  type RenderErrorInfo,
  type SectionStreamProps,
  type StatefulTsxView,
  type StatelessTsxView,
  type Ts0ViewProps,
  type TsxChunkSource,
  type TsxSection,
  type ValidatedElementNode,
  type ValidatedTreeNode,
} from "./types.js"

function renderTree<C extends CatalogConfig>(
  node: ValidatedTreeNode<C>,
  registry: CatalogRegistry<NoInfer<C>>,
  options?: CatalogRenderOptions<C>
): ReactNode {
  return renderWithHandlers(node, registry, options)
}

const DOCUMENT_TAGS = new Set([
  "script",
  "style",
  "base",
  "link",
  "meta",
  "title",
])

type ErrorObservers = {
  // Undefined before the first commit and null after cleanup.
  readonly current: Pick<Ts0ViewProps, "onError"> | undefined | null
}

function renderWithHandlers<C extends CatalogConfig>(
  node: ValidatedTreeNode<C>,
  registry: CatalogRegistry<NoInfer<C>>,
  options: CatalogRenderOptions<C> | undefined,
  observers?: ErrorObservers
): ReactNode {
  let onControlError: ((error: unknown) => void) | undefined
  const nodeAttributes = options?.nodeAttributes
  function render(value: ValidatedTreeNode<C>, index?: number): ReactNode {
    if (value === null || typeof value === "string") {
      return value
    }
    if (value.type === null) {
      return createElement(Fragment, { key: index }, value.children.map(render))
    }
    const component = Object.getOwnPropertyDescriptor(
      registry,
      value.type
    )?.value
    if (component === undefined || component === null) {
      throw new CatalogError(
        "UNKNOWN_COMPONENT",
        `No React component is registered for "${value.type}".`
      )
    }
    const { key, ...data } = value.props
    if (typeof component === "string") {
      if (DOCUMENT_TAGS.has(component.toLowerCase())) {
        throw new CatalogError(
          "INVALID_CATALOG_INPUT",
          `<${value.type}>: the tag "${component}" cannot be a registry entry: this tag can affect the whole document.`
        )
      }
      checkTagProps(component, value.type, data)
      // React DOM cannot take admitted objects, which have no prototype.
      for (const name of Object.keys(data)) {
        const prop = data[name]
        if (typeof prop === "object" && prop !== null) {
          throw new CatalogError(
            "INVALID_PROP",
            `<${value.type}>: invalid value for prop ${JSON.stringify(name)}: the tag "${component}" cannot take an object. Register a component that maps it.`
          )
        }
      }
    }
    const props = {
      ...data,
      key: isJsxKey(key) ? key : index,
    }
    for (const [name, command] of Object.entries(value.commands)) {
      Object.defineProperty(props, name, {
        value: () => {
          const onCommand = options?.onCommand
          return (
            onCommand != null &&
            Reflect.apply(onCommand, options, [
              command,
              { node: value, prop: name },
            ]) !== false
          )
        },
        enumerable: true,
        configurable: true,
      })
    }
    if (value.actions !== undefined) {
      const onError = options?.onError
      if (
        onControlError === undefined &&
        (onError !== undefined || observers !== undefined)
      ) {
        onControlError = (error) => {
          const current = observers?.current
          if (current === null) {
            return
          }
          const report = current === undefined ? onError : current.onError
          if (report === undefined) {
            throw error
          }
          report(formatRenderError(error))
        }
      }
      // The catalog admits the descriptor and checks the value before dispatch.
      const onAction = options?.onAction as
        ((action: Action, origin: DispatchOrigin<C>) => unknown) | undefined
      for (const name of Object.keys(value.actions)) {
        Object.defineProperty(props, name, {
          value: bindAction(value, name, onAction, onControlError),
          enumerable: true,
          configurable: true,
        })
      }
    }
    if (nodeAttributes !== undefined) {
      addNodeAttributes(props, value, nodeAttributes(value))
    }
    const children = value.children.map(render)
    if (children.length === 0) {
      return createElement(component, props)
    }
    return createElement(
      component,
      props,
      children.length === 1 ? children[0] : children
    )
  }
  return render(node)
}

// A host mark never shares a name with a guest prop, action or command.
function addNodeAttributes(
  props: Record<string, unknown>,
  node: ValidatedElementNode,
  attributes: unknown
): void {
  if (attributes === undefined) {
    return
  }
  if (typeof attributes !== "object" || attributes === null) {
    throw new CatalogError(
      "INVALID_CATALOG_INPUT",
      `<${node.type}>: nodeAttributes must return an object or undefined.`
    )
  }
  for (const name of Object.keys(attributes)) {
    const value: unknown = Reflect.get(attributes, name)
    if (!name.startsWith("data-")) {
      throw new CatalogError(
        "INVALID_CATALOG_INPUT",
        `<${node.type}>: nodeAttributes returned ${JSON.stringify(name)}. Only data-* attributes are allowed.`
      )
    }
    if (
      typeof value !== "string" &&
      typeof value !== "boolean" &&
      !(typeof value === "number" && Number.isFinite(value))
    ) {
      throw new CatalogError(
        "INVALID_CATALOG_INPUT",
        `<${node.type}>: nodeAttributes returned an invalid value for ${JSON.stringify(name)}. Use a string, a finite number or a boolean.`
      )
    }
    if (
      Object.hasOwn(node.props, name) ||
      Object.hasOwn(node.commands, name) ||
      (node.actions !== undefined && Object.hasOwn(node.actions, name))
    ) {
      throw new CatalogError(
        "INVALID_CATALOG_INPUT",
        `<${node.type}>: nodeAttributes returned ${JSON.stringify(name)}, which the guest already passes as a prop. Keep host attribute names out of the catalog's prop schemas.`
      )
    }
    props[name] = value
  }
}

type Result<T> = { value: T } | { error: unknown }

function capture<T>(run: () => T): Result<T> {
  try {
    return { value: run() }
  } catch (error) {
    if (isThenable(error)) {
      throw error
    }
    return { error }
  }
}

type ViewRetry = {
  readonly view: object
  readonly data: Ts0ViewProps["data"]
  readonly revision?: object
  suspensions: RenderSuspensions
}

type ViewData = Ts0ViewProps["data"]
type MountRetries = {
  objects: WeakMap<object, ViewRetry>
  scalars: Map<Exclude<ViewData, object> | symbol, ViewRetry>
}
const mountRetries = new WeakMap<object, MountRetries>()
const negativeZero = Symbol()

function useViewEvaluation(view: object, data: ViewData) {
  // Before the first commit React may discard every hook, even while the
  // same input is waiting to retry. Keep its count for the lifetime of the
  // input; a collected wakeable must never replenish the suspension budget.
  const mounted = useRef<{ retry?: ViewRetry } | undefined>(undefined)
  const instance = mounted.current
  let mounts = instance === undefined ? mountRetries.get(view) : undefined
  const key = Object.is(data, -0) ? negativeZero : data
  const object = typeof key === "object" && key !== null
  let retry =
    instance?.retry ??
    (object ? mounts?.objects.get(key) : mounts?.scalars.get(key))
  let finished = false
  useInsertionEffect(() => {
    mounted.current ??= {}
    if (finished && instance !== undefined && instance.retry === retry) {
      instance.retry = undefined
    }
  })

  return function evaluate<T>(
    run: () => T,
    revision?: object,
    initializing = false
  ): Result<T> {
    const previous =
      retry?.view === view &&
      Object.is(retry.data, data) &&
      retry.revision === revision
        ? retry
        : undefined
    const result = capture(() =>
      evaluateWithSuspense(run, previous?.suspensions, (suspensions) => {
        if (previous !== undefined) {
          previous.suspensions = suspensions
          return
        }
        retry = { view, data, revision, suspensions }
        if (instance !== undefined) {
          instance.retry = retry
          return
        }
        if (mounts === undefined) {
          mounts = { objects: new WeakMap(), scalars: new Map() }
          mountRetries.set(view, mounts)
        }
        if (object) {
          mounts.objects.set(key, retry)
        } else {
          // A scalar has no weak identity. Bound abandoned scalar inputs too.
          if (mounts.scalars.size >= MAX_SUSPENSIONS) {
            throw mountLimit
          }
          mounts.scalars.set(key, retry)
        }
      })
    )
    finished = !initializing || "error" in result
    // Server rendering has no commit effects. Release a finished mount here.
    if (finished && mounts !== undefined && previous !== undefined) {
      if (object) {
        mounts.objects.delete(key)
      } else {
        mounts.scalars.delete(key)
      }
    }
    return result
  }
}

type ViewRendering<C extends CatalogConfig> = Pick<
  Ts0ViewProps<C>,
  | "components"
  | "onAction"
  | "onCommand"
  | "onError"
  | "nodeAttributes"
  | "fallback"
>

type SavedState = Ts0ViewProps["defaultState"]
type StateSnapshot =
  | { value: Exclude<SavedState, undefined>; updated?: true }
  | { error: unknown; data: Ts0ViewProps["data"]; savedState: SavedState }

function useRenderedView<C extends CatalogConfig>(
  evaluated: Result<ValidatedTreeNode<C>>,
  {
    components,
    onAction,
    onCommand,
    onError,
    nodeAttributes,
    fallback,
  }: ViewRendering<C>,
  observers?: ErrorObservers
): ReactNode {
  const result = useMemo(
    () =>
      "error" in evaluated
        ? evaluated
        : capture(() =>
            renderWithHandlers<C>(
              evaluated.value,
              components,
              { onAction, onCommand, onError, nodeAttributes },
              observers
            )
          ),
    [
      evaluated,
      components,
      onAction,
      onCommand,
      onError,
      nodeAttributes,
      observers,
    ]
  )
  useEffect(() => {
    if ("error" in result) {
      onError?.(formatRenderError(result.error))
    }
  }, [result, onError])
  if ("error" in result) {
    if (fallback === undefined && onError === undefined) {
      throw originalRenderError(result.error)
    }
    return fallback ?? null
  }
  return result.value
}

function StatelessView<C extends CatalogConfig>(
  props: Ts0ViewProps<C> & { view: StatelessTsxView<C> }
): ReactNode {
  const { view, data } = props
  const evaluate = useViewEvaluation(view, data)
  const evaluated = useMemo(
    () => evaluate(() => renderView(view, data)),
    [view, data]
  )
  return useRenderedView(evaluated, props)
}

function StatefulView<C extends CatalogConfig>(
  props: Ts0ViewProps<C> & { view: StatefulTsxView<C> }
): ReactNode {
  const { view, data, defaultState, onStateChange, onAction, onError } = props
  const evaluate = useViewEvaluation(view, data)
  function initialize(savedState: SavedState): StateSnapshot {
    const result = evaluate(
      () =>
        savedState !== undefined
          ? view.restoreState(savedState)
          : view.initialState(data),
      undefined,
      true
    )
    return "error" in result ? { ...result, data, savedState } : result
  }
  const [storedSnapshot, setSnapshot] = useState(() => initialize(defaultState))
  const snapshot =
    "error" in storedSnapshot && !Object.is(storedSnapshot.data, data)
      ? initialize(storedSnapshot.savedState)
      : storedSnapshot
  if (snapshot !== storedSnapshot) {
    setSnapshot(snapshot)
  }
  const accepted = useRef(snapshot)
  const initialized = "value" in snapshot
  const observers = useRef<
    | Pick<Ts0ViewProps<C>, "onStateChange" | "onAction" | "onError">
    | undefined
    | null
  >(undefined)
  // Suspense can disconnect layout effects while this lifetime is still mounted.
  useInsertionEffect(() => {
    // Install recovered state only once React commits it.
    if (initialized && "error" in accepted.current) {
      accepted.current = snapshot
    }
    observers.current = { onStateChange, onAction, onError }
    return () => {
      observers.current = null
    }
  }, [initialized, onStateChange, onAction, onError])

  const dispatch = useCallback<NonNullable<Ts0ViewProps<C>["onAction"]>>(
    (action, origin) => {
      const current = observers.current
      const previous = accepted.current
      if (!current || "error" in previous) {
        return false
      }
      let next: Result<ReturnType<typeof view.reducer>>
      try {
        next = { value: view.reducer(previous.value, action) }
      } catch (error) {
        next = { error }
      }
      const failures: unknown[] = []
      try {
        if ("error" in next) {
          if (current.onError === undefined) {
            failures.push(next.error)
          } else {
            current.onError(formatRenderError(next.error))
          }
        } else {
          const updated = Object.is(next.value, previous.value)
            ? previous
            : { ...next, updated: true as const }
          accepted.current = updated
          setSnapshot(updated)
          current.onStateChange?.(next.value, action)
        }
      } catch (error) {
        if ("error" in next) {
          failures.push(next.error)
        }
        failures.push(error)
      }
      try {
        current.onAction?.(action, origin)
      } catch (error) {
        failures.push(error)
      }
      if (failures.length > 1) {
        throw new AggregateError(
          failures,
          "Multiple failures during action dispatch."
        )
      }
      if (failures.length === 1) {
        throw failures[0]
      }
      return !("error" in next)
    },
    [view]
  )
  const evaluated = useMemo(
    () =>
      "error" in snapshot
        ? snapshot
        : evaluate(
            () => renderView(view, data, snapshot.value),
            snapshot.updated ? snapshot : undefined
          ),
    [snapshot, view, data]
  )
  return useRenderedView(evaluated, { ...props, onAction: dispatch }, observers)
}

function Ts0View<C extends CatalogConfig>(props: Ts0ViewProps<C>): ReactNode {
  const { view } = props
  const stateful = view.initialState !== undefined
  const revisionView = stateful ? view : undefined
  const [revision, setRevision] = useState(() => ({
    view: revisionView,
    key: 0,
  }))
  if (revision.view !== revisionView) {
    // React retries this render with the new key before reconciling the child.
    setRevision({ view: revisionView, key: revision.key + 1 })
    return null
  }
  return !stateful
    ? createElement(StatelessView<C>, { ...props, view })
    : createElement(StatefulView<C>, {
        ...props,
        view,
        key: revision.key,
        defaultState: revision.key === 0 ? props.defaultState : undefined,
      })
}

type SlotSnapshot<C extends CatalogConfig> = {
  readonly result: Result<ValidatedTreeNode<C>>
  readonly compiled: Result<StatelessTsxView<C> | undefined>
  readonly source?: string
  readonly options: CompileTsxOptions<C>
  readonly data: SectionStreamProps<C>["data"]
}

type SlotEntry<C extends CatalogConfig> =
  SlotSnapshot<C> | { readonly error: RenderErrorInfo }

type StreamState<C extends CatalogConfig> = {
  readonly stream: TsxChunkSource
  readonly signal?: AbortSignal
  readonly entries: ReadonlyMap<string, SlotEntry<C>>
  readonly error?: RenderErrorInfo
}

function sectionFallback({
  id,
  error,
  fallback,
  placeholder,
}: {
  readonly id: string
  readonly error: RenderErrorInfo
  readonly fallback: SectionStreamProps["errorFallback"]
  readonly placeholder: ReactNode
}): ReactNode {
  return typeof fallback === "function"
    ? fallback(id, error)
    : fallback === undefined
      ? placeholder
      : fallback
}

function SlotView<C extends CatalogConfig>({
  id,
  snapshot,
  recovered,
  options,
  data,
  components,
  onAction,
  onCommand,
  nodeAttributes,
  placeholder,
  errorFallback,
  reportError,
}: Pick<
  SectionStreamProps<C>,
  | "data"
  | "components"
  | "onAction"
  | "onCommand"
  | "nodeAttributes"
  | "placeholder"
  | "errorFallback"
> & {
  readonly id: string
  readonly snapshot: SlotSnapshot<C>
  readonly recovered: WeakSet<SlotSnapshot<C>>
  readonly options: CompileTsxOptions<C>
  readonly reportError: (id: string, error: RenderErrorInfo) => void
}): ReactNode {
  const { source } = snapshot
  const useSnapshot =
    options === snapshot.options && Object.is(data, snapshot.data)
  const compiled = useMemo(() => {
    if (
      source === undefined ||
      useSnapshot ||
      (options === snapshot.options &&
        ("error" in snapshot.compiled || snapshot.compiled.value !== undefined))
    ) {
      return snapshot.compiled
    }
    return capture(() =>
      requireStatelessSection(id, compileTsxView(source, options))
    )
  }, [snapshot, options, source, id, useSnapshot])
  const evaluated = useMemo(() => {
    if (useSnapshot) {
      return snapshot.result
    }
    if ("error" in compiled) {
      return compiled
    }
    const view = compiled.value
    return view === undefined
      ? snapshot.result
      : capture(() => renderView(view, data))
  }, [snapshot, compiled, data, useSnapshot])
  const rendered = useMemo(() => {
    const result =
      "error" in evaluated
        ? evaluated
        : capture(() =>
            renderTree<C>(evaluated.value, components, {
              onAction,
              onCommand,
              nodeAttributes,
            })
          )
    return "error" in result
      ? {
          error: formatRenderError(result.error),
          reported: result === snapshot.result,
        }
      : result
  }, [snapshot, evaluated, components, onAction, onCommand, nodeAttributes])
  const previousFailure = useRef<
    | { id: string; source: string | undefined; error: RenderErrorInfo }
    | undefined
  >(undefined)
  useEffect(() => {
    if ("value" in evaluated && "error" in snapshot.result) {
      // Input changes can make the first revision valid after it arrives.
      recovered.add(snapshot)
    }
    if ("value" in rendered) {
      previousFailure.current = undefined
      return
    }

    const { error, reported } = rendered
    const previous = previousFailure.current
    previousFailure.current = { id, source, error }
    if (
      !reported &&
      (previous?.id !== id ||
        previous.source !== source ||
        previous.error.code !== error.code ||
        previous.error.category !== error.category ||
        previous.error.message !== error.message ||
        previous.error.span?.module !== error.span?.module ||
        previous.error.span?.line !== error.span?.line ||
        previous.error.span?.column !== error.span?.column)
    ) {
      reportError(id, error)
    }
  }, [id, source, evaluated, reportError, rendered, snapshot, recovered])
  return "value" in rendered
    ? rendered.value
    : sectionFallback({
        id,
        error: rendered.error,
        fallback: errorFallback,
        placeholder,
      })
}

function SectionStream<C extends CatalogConfig>({
  stream,
  slots,
  catalog,
  data,
  exportName,
  autoImport,
  jsxCallSites,
  limits,
  modules,
  extraImports,
  maxSectionBytes,
  signal,
  components,
  initialSlots,
  placeholder,
  errorFallback,
  onAction,
  onCommand,
  nodeAttributes,
  onSectionError,
}: SectionStreamProps<C>): ReactNode {
  const options = useMemo<CompileTsxOptions<C>>(
    () => ({
      catalog,
      exportName,
      autoImport,
      jsxCallSites,
      limits,
      modules,
      extraImports,
    }),
    [
      catalog,
      exportName,
      autoImport,
      jsxCallSites,
      limits,
      modules,
      extraImports,
    ]
  )
  // The slot IDs and byte limit belong to the stream's framing.
  const layout = useMemo(
    () => ({
      allowed: validateSlotIds(slots),
      maxBytes: sectionByteLimit(maxSectionBytes),
    }),
    [stream]
  )
  const initialInputs = useMemo(
    () => ({ options, data }),
    [initialSlots, layout]
  )
  const [seedState, setSeedState] = useState(() => admitSeeds())
  const sameSeedScope =
    seedState.layout === layout && seedState.catalog === catalog
  const seedsChanged = !sameSeedScope || seedState.initialSlots !== initialSlots
  if (seedsChanged) {
    setSeedState(admitSeeds(sameSeedScope ? seedState.accepted : undefined))
  }
  const { entries: seeds, errors: seedErrors } = seedState

  function admitSeeds(previous?: ReadonlyMap<string, SlotSnapshot<C>>) {
    const accepted = new Map(previous)
    const entries = new Map<string, SlotEntry<C>>()
    const errors = new Map<string, RenderErrorInfo>()
    for (const id of layout.allowed) {
      const seed = initialSlots?.get(id)
      if (seed === undefined) {
        continue
      }
      const checked = capture(() => {
        if (seed.view !== undefined) {
          const view = requireStatelessSection(id, seed.view)
          const origin = viewSources.get(view)?.origin
          if (origin !== undefined) {
            const { tree } = seed
            const originalTree =
              typeof tree === "object" && tree !== null
                ? treeSources.get(tree)
                : undefined
            return {
              ...initialInputs,
              compiled: { value: undefined },
              source: origin.source,
              result: {
                value:
                  originalTree?.origin === origin && origin.catalog === catalog
                    ? tree
                    : validateCatalogTree(catalog, serializeTree(tree)),
              },
            }
          }
        }
        return {
          ...initialInputs,
          compiled: { value: undefined },
          result: { value: validateCatalogTree(catalog, seed.tree) },
        }
      })
      if ("error" in checked) {
        const error = formatRenderError(checked.error)
        errors.set(id, error)
        entries.set(id, accepted.get(id) ?? { error })
      } else {
        accepted.set(id, checked.value)
        entries.set(id, checked.value)
      }
    }
    return { initialSlots, layout, catalog, entries, errors, accepted }
  }
  const [state, setState] = useState<StreamState<C>>()
  const [recovered] = useState(() => new WeakSet<SlotSnapshot<C>>())

  function acceptedSnapshot(entry: SlotEntry<C> | undefined) {
    return entry !== undefined &&
      "result" in entry &&
      ("value" in entry.result || recovered.has(entry))
      ? entry
      : undefined
  }
  const latest = useRef({ options, data, onSectionError, seeds })
  const inputChange = useRef<AbortSignal | undefined>(undefined)
  useEffect(() => {
    latest.current = { options, data, onSectionError, seeds }
  }, [options, data, onSectionError, seeds])
  useEffect(() => {
    const controller = new AbortController()
    inputChange.current = controller.signal
    return () => controller.abort()
  }, [options, data])
  const reportError = useCallback(
    (id: string, error: RenderErrorInfo) =>
      latest.current.onSectionError?.(id, error),
    []
  )
  useEffect(() => {
    for (const [id, error] of seedErrors) {
      reportError(id, error)
    }
  }, [seedErrors, reportError])

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    const forwardAbort = () => controller.abort(signal?.reason)
    if (signal?.aborted) {
      forwardAbort()
    } else {
      signal?.addEventListener("abort", forwardAbort, { once: true })
    }
    const entries = new Map<string, SlotEntry<C>>()
    const { allowed, maxBytes } = layout
    const missing = new Set(allowed)
    for (const id of latest.current.seeds.keys()) {
      missing.delete(id)
    }
    let streamError: RenderErrorInfo | undefined
    const iterator = evaluateSections(
      stream,
      allowed,
      maxBytes,
      missing,
      controller.signal,
      evaluate
    )
    const publish = () =>
      setState({
        stream,
        signal,
        entries: new Map(entries),
        error: streamError,
      })
    const acceptedFor = (id: string) =>
      acceptedSnapshot(entries.get(id)) ??
      acceptedSnapshot(latest.current.seeds.get(id))
    const recordError = (
      id: string,
      error: RenderErrorInfo,
      failure?: SlotSnapshot<C>
    ) => {
      if (id === "") {
        streamError = error
        publish()
      } else if (allowed.has(id) && acceptedFor(id) === undefined) {
        entries.set(id, failure ?? { error })
        publish()
      }
      reportError(id, error)
    }
    function evaluate({ id, source }: TsxSection, signal: AbortSignal) {
      if (acceptedFor(id)?.source === source) {
        return
      }
      let { options, data } = latest.current
      let view: StatelessTsxView<C> | undefined
      const snapshot = (
        result: SlotSnapshot<C>["result"]
      ): SlotSnapshot<C> => ({
        source,
        options,
        data,
        compiled:
          view === undefined && "error" in result ? result : { value: view },
        result,
      })
      try {
        const result = evaluateUntilSettled(
          () => {
            const inputs = latest.current
            if (options !== inputs.options) {
              options = inputs.options
              view = undefined
            }
            data = inputs.data
            view ??= requireStatelessSection(
              id,
              compileTsxView(source, options)
            )
            return renderView(view, data)
          },
          signal,
          () => inputChange.current
        )
        return result instanceof Promise
          ? result.then(
              (value) => snapshot({ value }),
              (error: unknown) => snapshot({ error })
            )
          : snapshot({ value: result })
      } catch (error) {
        return snapshot({ error })
      }
    }
    publish()
    const consume = async (): Promise<void> => {
      // React may run setup and cleanup before the first real mount in development.
      await Promise.resolve()
      if (!active) {
        return
      }
      try {
        for await (const result of iterator) {
          if (!active || controller.signal.aborted) {
            break
          }
          const { id } = result
          if ("error" in result) {
            recordError(id, result.error)
          } else if (result.value !== undefined) {
            const snapshot = result.value
            if ("error" in snapshot.result) {
              recordError(
                id,
                formatRenderError(snapshot.result.error),
                snapshot
              )
            } else {
              entries.set(id, snapshot)
              publish()
            }
          }
        }
      } catch (error) {
        if (active && !controller.signal.aborted) {
          recordError("", formatStreamError(error))
        }
      }
    }
    void consume()
    return () => {
      active = false
      signal?.removeEventListener("abort", forwardAbort)
      controller.abort()
      void iterator.return(undefined).catch(() => undefined)
    }
  }, [stream, signal, layout, recovered, reportError])

  if (seedsChanged) {
    return null
  }
  const current =
    state?.stream === stream && state.signal === signal ? state : undefined
  return createElement(
    Fragment,
    null,
    Array.from(layout.allowed, (id) => {
      const live = current?.entries.get(id)
      const seed = seeds.get(id)
      const entry =
        acceptedSnapshot(live) ?? acceptedSnapshot(seed) ?? live ?? seed
      if (entry !== undefined && "result" in entry) {
        return createElement(
          Suspense,
          { key: id, fallback: placeholder },
          createElement(SlotView<C>, {
            id,
            snapshot: entry,
            recovered,
            options,
            data,
            components,
            onAction,
            onCommand,
            nodeAttributes,
            placeholder,
            errorFallback,
            reportError,
          })
        )
      }
      const error = entry?.error ?? current?.error
      return createElement(
        Fragment,
        { key: id },
        error === undefined
          ? placeholder
          : sectionFallback({ id, error, fallback: errorFallback, placeholder })
      )
    })
  )
}

export { renderTree, SectionStream, Ts0View }
