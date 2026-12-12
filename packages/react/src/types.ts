import type {
  Arg,
  CallMetrics,
  CompileOptions,
  Data,
  ImportRef,
  Limits,
  JsxElementSpan,
  SourceSpan,
  Ts0Error,
  Ts0ErrorCategory,
} from "@ts0/core"
import type { ElementType, ReactNode } from "react"

type PropSchema<T = unknown> =
  ((value: unknown) => T) | { readonly parse: (value: unknown) => T }

type PropShape = Readonly<Record<string, PropSchema>>

type PropInfo = {
  readonly optional: boolean
  readonly nullable: boolean
} & (
  | { readonly kind: "array"; readonly item: PropInfo }
  | {
      readonly kind: "object"
      readonly fields: Readonly<Record<string, PropInfo>>
    }
  | { readonly kind: "action"; readonly value?: PropInfo }
  | { readonly kind: "command"; readonly commands: readonly string[] }
  | { readonly kind: "enum"; readonly values: readonly string[] }
  | {
      readonly kind: "string" | "number" | "boolean" | "safeUrl" | "custom"
    }
)

declare const optionalProp: unique symbol
declare const commandProp: unique symbol
declare const actionProp: unique symbol
declare const propInput: unique symbol

type OptionalPropSchema<T, Inner = PropSchema<T>> = PropSchema<T> & {
  readonly [optionalProp]: Inner
}

type CommandPropSchema<Allowed extends readonly string[] | undefined> =
  PropSchema<
    Command & {
      readonly type: Allowed extends readonly string[]
        ? Allowed[number]
        : string
    }
  > & {
    readonly [commandProp]: Allowed
  }

type ActionDescriptor = {
  readonly type: string
  readonly payload?: Data
}

type Action = ActionDescriptor & { readonly value?: Data }

type ActionPropSchema<Value extends PropSchema | undefined> =
  PropSchema<ActionDescriptor> & { readonly [actionProp]: Value }

type BuiltinPropSchema<Output, Input = Output> = PropSchema<Output> & {
  readonly [propInput]: Input
}

type SafeUrlOptions = {
  readonly schemes?: readonly string[]
  readonly relative?: boolean
}

type InferProp<Schema> = Schema extends PropSchema<infer T> ? T : never

type InferInput<Schema> =
  Schema extends OptionalPropSchema<unknown, infer Inner>
    ? InferInput<Inner>
    : Schema extends BuiltinPropSchema<unknown, infer Input>
      ? Input
      : Schema extends
            | ActionPropSchema<PropSchema | undefined>
            | CommandPropSchema<readonly string[] | undefined>
        ? InferProp<Schema>
        : Data

type ShapeMode = "parsed" | "host" | "input"

type ShapeProps<Shape extends PropShape, Mode extends ShapeMode> = {
  readonly [
    K in keyof Shape as Shape[K] extends OptionalPropSchema<unknown, unknown>
      ? never
      : K
  ]: ShapeValue<Shape[K], Mode>
} & {
  readonly [
    K in keyof Shape as Shape[K] extends OptionalPropSchema<unknown, unknown>
      ? K
      : never
  ]?: ShapeValue<Shape[K], Mode>
}

type ShapeValue<Schema, Mode extends ShapeMode> = Mode extends "host"
  ? Schema extends OptionalPropSchema<unknown, infer Inner>
    ? ShapeValue<Inner, "host">
    : Schema extends CommandPropSchema<readonly string[] | undefined>
      ? () => boolean
      : Schema extends ActionPropSchema<infer Value>
        ? Value extends PropSchema
          ? (value: InferInput<Value>) => boolean
          : () => boolean
        : InferProp<Schema>
  : Mode extends "input"
    ? InferInput<Schema>
    : InferProp<Schema>

type Simplify<T> = { [K in keyof T]: T[K] }

type InferShape<Shape extends PropShape> = Simplify<ShapeProps<Shape, "parsed">>
type InferInputShape<Shape extends PropShape> = Simplify<
  ShapeProps<Shape, "input">
>

type ComponentSchema = {
  /** Trusted wrappers must scope these references before reaching the DOM. */
  readonly documentProps?: readonly ("id" | "htmlFor")[]
  readonly unlisted?: boolean
  readonly props?: PropShape
  readonly within?: readonly string[]
  readonly children?:
    | boolean
    | {
        readonly allowed?: readonly string[]
        readonly max?: number
      }
}

type CommandSpec = {
  readonly description?: string
  readonly payload?: PropShape
}

type Command = {
  readonly type: string
  readonly payload?: Readonly<Record<string, Data>>
}

type TreeLimits = {
  readonly maxNodes?: number
  readonly maxDepth?: number
  readonly maxTextLength?: number
}

type CatalogConfig = {
  readonly module?: string
  readonly components: Readonly<Record<string, ComponentSchema>>
  readonly commands?: Readonly<Record<string, CommandSpec>>
  readonly limits?: TreeLimits
}

declare const catalogConfig: unique symbol

type ConfigOf<C> = C extends CatalogConfig
  ? C
  : C extends { readonly [catalogConfig]?: infer Config extends CatalogConfig }
    ? Config
    : never

type CatalogCommand<C extends CatalogConfig | Catalog> = CommandsOf<ConfigOf<C>>

type CommandsOf<C extends CatalogConfig> = C extends unknown
  ? "commands" extends keyof C
    ? CommandsFrom<NonNullable<C["commands"]>>
    : never
  : never

type CommandsFrom<Specs> = [Specs] extends [never]
  ? never
  : string extends keyof Specs
    ? Command
    : {
        [K in Extract<keyof Specs, string>]: {
          readonly type: K
        } & CommandPayload<Specs[K]>
      }[Extract<keyof Specs, string>]

type CommandPayload<Spec> = Spec extends {
  readonly payload: infer Shape extends PropShape
}
  ? { readonly payload: InferredPayload<Shape> }
  : Spec extends { readonly payload?: infer Shape extends PropShape }
    ? "payload" extends keyof Spec
      ? { readonly payload?: InferredPayload<Shape> }
      : { readonly payload?: never }
    : { readonly payload?: never }

type InferredPayload<Shape extends PropShape> =
  InferShape<Shape> extends NonNullable<Command["payload"]>
    ? InferShape<Shape>
    : InferShape<Shape> & NonNullable<Command["payload"]>

// Intersect a parser output with its matching Data container.
type InferredActionValue<Output> = unknown extends Output
  ? Data
  : Output extends Data
    ? Output
    : Output extends readonly unknown[]
      ? Output & readonly Data[]
      : Output extends object
        ? Output & Readonly<Record<string, Data>>
        : never

type ActionForSchema<Schema> =
  Schema extends OptionalPropSchema<unknown, infer Inner>
    ? ActionForSchema<Inner>
    : Schema extends ActionPropSchema<infer Value>
      ? Value extends PropSchema
        ? ActionDescriptor & {
            readonly value: InferredActionValue<InferProp<Value>>
          }
        : ActionDescriptor & { readonly value?: never }
      : never

type ComponentActions<Component extends ComponentSchema> = Component extends {
  readonly props: infer Shape extends PropShape
}
  ? string extends keyof Shape
    ? Action
    : ActionForSchema<Shape[keyof Shape]>
  : "props" extends keyof Component
    ? Action
    : never

type ActionsOf<C extends CatalogConfig> = C extends unknown
  ? string extends keyof C["components"]
    ? Action
    : {
        [Name in keyof C["components"]]: ComponentActions<C["components"][Name]>
      }[keyof C["components"]]
  : never

type CatalogComponentProps<
  C extends CatalogConfig | Catalog,
  Name extends keyof ConfigOf<C>["components"],
> = Simplify<HostProps<ConfigOf<C>["components"][Name]>>

type HostProps<Component> = (Component extends {
  readonly props: infer Shape extends PropShape
}
  ? ShapeProps<Shape, "host">
  : {}) &
  (Component extends { readonly children: true | object }
    ? { readonly children?: ReactNode }
    : {})

type CatalogRegistry<C extends CatalogConfig | Catalog> =
  string extends keyof ConfigOf<C>["components"]
    ? ReactRegistry
    : {
        readonly [Name in keyof ConfigOf<C>["components"]]: ElementType<
          CatalogComponentProps<C, Name>
        >
      }

type ValidatedElementNode<out C extends CatalogConfig = CatalogConfig> = {
  readonly [catalogConfig]?: C
  readonly type: string | null
  readonly props: Readonly<Record<string, Data>>
  readonly children: readonly (string | ValidatedElementNode<C>)[]
  readonly commands: Readonly<Record<string, CatalogCommand<C>>>
  readonly actions?: Readonly<Record<string, ActionDescriptor>>
}

type ValidatedTreeNode<C extends CatalogConfig = CatalogConfig> =
  string | ValidatedElementNode<C> | null

type CatalogErrorCode =
  | "INVALID_CATALOG_INPUT"
  | "UNKNOWN_COMPONENT"
  | "MISPLACED_COMPONENT"
  | "INVALID_PROP"
  | "INVALID_ACTION_INPUT"
  | "UNKNOWN_COMMAND"
  | "UNSAFE_TREE"
  | "DEPTH_LIMIT"
  | "NODE_LIMIT"
  | "TEXT_LIMIT"

class CatalogError extends Error {
  constructor(
    readonly code: CatalogErrorCode,
    message: string,
    readonly span?: SourceSpan
  ) {
    super(message)
    this.name = "CatalogError"
  }
}

// Raw descriptors are recorded from the failing node outwards.
const catalogErrorNodes = new WeakMap<CatalogError, object[]>()
// The raw descriptor behind each admitted element, for source positions.
const elementSources = new WeakMap<object, object>()
const catalogs = new WeakSet<object>()

type Catalog<C extends CatalogConfig = CatalogConfig> = {
  readonly [catalogConfig]?: C
  readonly module: string
  readonly imports: Readonly<Record<string, string>>
  componentOf(component: string): ComponentInfo | undefined
  describe(): CatalogDescription
  propsOf(component: string): Readonly<Record<string, PropInfo>> | undefined
  validateTree(raw: unknown, overrides?: TreeLimits): ValidatedTreeNode<C>
}

type ComponentInfo = {
  readonly props: Readonly<Record<string, PropInfo>>
  readonly within?: readonly string[]
  readonly children: {
    readonly max?: number
    readonly allowed?: readonly string[]
  }
}

type CatalogDescription = {
  readonly module: string
  readonly components: Readonly<Record<string, ComponentInfo>>
  readonly commands: Readonly<
    Record<
      string,
      {
        readonly description?: string
        readonly payload?: Readonly<Record<string, PropInfo>>
        readonly props: readonly string[]
      }
    >
  >
}

type RenderErrorInfo = {
  readonly code: string
  readonly category: Ts0ErrorCategory | "catalog" | "stream"
  readonly message: string
  readonly span?: SourceSpan
  readonly phase?: Ts0Error["phase"]
}

class TsxSectionError extends Error {
  readonly category = "stream"

  constructor(
    readonly code: string,
    readonly id: string,
    message: string,
    readonly span?: SourceSpan
  ) {
    super(message)
    this.name = "TsxSectionError"
  }
}

type CompileTsxOptions<C extends CatalogConfig = CatalogConfig> = {
  readonly catalog: Catalog<C>
  readonly exportName?: string
  readonly limits?: Limits
  readonly jsxCallSites?: boolean
  readonly autoImport?: boolean
  readonly modules?: CompileOptions["modules"]
  readonly extraImports?: CompileOptions["imports"]
}

type ViewExports = {
  readonly modules: readonly string[]
  readonly exports: readonly string[]
  readonly imports: readonly ImportRef[]
  readonly exportName: string
  /** Opening tag and guest JSX invocations active at creation, nearest caller first. */
  sourceOf(node: ValidatedTreeNode): JsxElementSpan | undefined
}

/** A validated tree and the cost of the guest call that produced it. */
type RenderResult<C extends CatalogConfig = CatalogConfig> = {
  readonly tree: ValidatedTreeNode<C>
  readonly metrics: CallMetrics
}

type StatelessTsxView<C extends CatalogConfig> = ViewExports & {
  readonly initialState?: never
  readonly reducer?: never
  readonly restoreState?: never
  render(data?: Arg): ValidatedTreeNode<C>
  renderWithMetrics(data?: Arg): RenderResult<C>
}

type StatefulTsxView<C extends CatalogConfig> = ViewExports & {
  readonly initialState: (data?: Arg) => Data
  readonly reducer: (state: Data, action: Action) => Data
  readonly restoreState: (state: unknown) => Data
  render(data: Arg, state: Data): ValidatedTreeNode<C>
  renderWithMetrics(data: Arg, state: Data): RenderResult<C>
}

type CompiledTsxView<C extends CatalogConfig = CatalogConfig> =
  StatelessTsxView<C> | StatefulTsxView<C>

type TsxChunks = AsyncIterable<string> | Iterable<string>

type TsxChunkSource = TsxChunks | ((signal: AbortSignal) => TsxChunks)

type TsxSection = {
  readonly id: string
  readonly source: string
}

type ParseTsxSectionsOptions = {
  readonly allowedSlots?: readonly string[]
  readonly maxSectionBytes?: number
  readonly signal?: AbortSignal
}

type DashboardSlotSpec = string

const SLOT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]*$/

function validateSlotIds(
  slots: readonly DashboardSlotSpec[]
): ReadonlySet<string> {
  const allowed = new Set<string>()
  for (const id of slots) {
    if (typeof id !== "string" || !SLOT_ID.test(id) || allowed.has(id)) {
      throw new TsxSectionError(
        "INVALID_SLOT_LAYOUT",
        "",
        "Slot IDs must be unique and match [A-Za-z0-9][A-Za-z0-9_-]*."
      )
    }
    allowed.add(id)
  }
  return allowed
}

async function withAbort<T>(
  signal: AbortSignal | undefined,
  run: () => T | PromiseLike<T>
): Promise<T> {
  if (signal === undefined) {
    return run()
  }
  signal.throwIfAborted()
  let onAbort!: () => void
  const canceled = new Promise<never>((_, reject) => {
    onAbort = () => reject(signal.reason)
    signal.addEventListener("abort", onAbort, { once: true })
  })
  try {
    // Keep a rejection handler on the producer even if cancellation wins.
    const pending = new Promise<T>((resolve) => resolve(run()))
    return await Promise.race([canceled, pending])
  } finally {
    signal.removeEventListener("abort", onAbort)
  }
}

type LayoutEvent = {
  readonly type: "layout"
  readonly slots: readonly DashboardSlotSpec[]
}

type AcceptedSlot<C extends CatalogConfig = CatalogConfig> = {
  readonly view: StatelessTsxView<C>
  readonly tree: ValidatedTreeNode<C>
}

type SectionEvent<C extends CatalogConfig = CatalogConfig> =
  | LayoutEvent
  | ({
      readonly type: "section"
      readonly id: string
    } & AcceptedSlot<C>)
  | {
      readonly type: "section-error"
      readonly id: string
      readonly error: RenderErrorInfo
      /** Position in the Markdown stream when the diagnostic points into it. */
      readonly documentSpan?: SourceSpan
    }

type StreamTsxOptions<C extends CatalogConfig = CatalogConfig> =
  CompileTsxOptions<C> & {
    readonly slots: readonly DashboardSlotSpec[]
    readonly data?: Arg
    readonly maxSectionBytes?: number
    readonly signal?: AbortSignal
  }

type StreamTsxViewOptions<C extends CatalogConfig = CatalogConfig> =
  CompileTsxOptions<C> & {
    readonly data?: Arg
    /**
     * Catalog component a frame draws, without props or children, for a tag
     * that no settled declaration defines yet. Without it, such a frame fails.
     */
    readonly pending?: Extract<keyof NoInfer<C>["components"], string>
    readonly signal?: AbortSignal
  }

type ViewStreamEvent<C extends CatalogConfig = CatalogConfig> =
  | { readonly type: "frame"; readonly tree: ValidatedTreeNode<C> }
  | { readonly type: "frame-error"; readonly error: RenderErrorInfo }
  | {
      readonly type: "view"
      readonly view: CompiledTsxView<C>
      readonly tree: ValidatedTreeNode<C>
    }
  | { readonly type: "error"; readonly error: RenderErrorInfo }

type DashboardGenerateContext = {
  readonly id: DashboardSlotSpec
  readonly attempt: number
  readonly feedback?: RenderErrorInfo
  readonly signal?: AbortSignal
}

type DashboardResolveEvent<C extends CatalogConfig = CatalogConfig> =
  | LayoutEvent
  | ({
      readonly type: "widget"
      readonly id: string
      readonly attempt: number
    } & AcceptedSlot<C>)
  | {
      readonly type: "widget-retry"
      readonly id: string
      readonly attempt: number
      readonly error: RenderErrorInfo
    }
  | {
      readonly type: "widget-error"
      readonly id: string
      readonly attempt: number
      readonly error: RenderErrorInfo
    }

type DashboardResolveOptions<C extends CatalogConfig = CatalogConfig> = Omit<
  StreamTsxOptions<C>,
  "maxSectionBytes"
> & {
  readonly generate: (ctx: DashboardGenerateContext) => Promise<string> | string
  readonly maxAttempts?: number
  readonly onEvent?: (event: DashboardResolveEvent<NoInfer<C>>) => void
}

type DashboardResolveResult<C extends CatalogConfig = CatalogConfig> = {
  readonly slots: readonly DashboardSlotSpec[]
  readonly resolved: Map<string, AcceptedSlot<C>>
  readonly errors: Map<string, RenderErrorInfo>
}

type ReactRegistry = Readonly<Record<string, ElementType>>

type DispatchOrigin<C extends CatalogConfig = CatalogConfig> = {
  readonly node: ValidatedElementNode<C>
  readonly prop: string
}

type RenderTreeOptions<
  C extends Command = Command,
  A extends Action = Action,
  Config extends CatalogConfig = CatalogConfig,
> = {
  readonly onCommand?: (command: C, origin: DispatchOrigin<Config>) => unknown
  readonly onAction?: (action: A, origin: DispatchOrigin<Config>) => unknown
  readonly onError?: (error: RenderErrorInfo) => void
  /**
   * Host attributes for each rendered element, such as a mark that links the
   * DOM back to `view.sourceOf(node)`. They are merged into the element's
   * props. Fragments get none. Return a plain object or `undefined`. Each key
   * must be a lowercase `data-` name and each value a string, a finite number
   * or a boolean. A key that the node already has as a prop, action or command,
   * in any letter case, also throws a `CatalogError`. A guest can pass a
   * `data-*` prop only when its catalog declares that name, so keep host
   * attribute names out of the catalog's prop schemas. Pass a stable function.
   */
  readonly nodeAttributes?: (
    node: ValidatedElementNode<Config>
  ) => NodeAttributes | undefined
}

type NodeAttributes = Readonly<
  Record<`data-${string}`, string | number | boolean>
>

type CatalogRenderOptions<C extends CatalogConfig> = RenderTreeOptions<
  CatalogCommand<NoInfer<C>>,
  ActionsOf<NoInfer<C>>,
  NoInfer<C>
>

type Ts0ViewProps<C extends CatalogConfig = CatalogConfig> =
  CatalogRenderOptions<C> & {
    readonly view: CompiledTsxView<C>
    readonly data?: Arg
    readonly defaultState?: Data
    readonly onStateChange?: (
      state: Data,
      action: ActionsOf<NoInfer<C>>
    ) => void
    readonly components: CatalogRegistry<NoInfer<C>>
    readonly fallback?: ReactNode
  }

type SectionStreamProps<C extends CatalogConfig = CatalogConfig> =
  StreamTsxOptions<C> &
    Omit<CatalogRenderOptions<C>, "onError"> & {
      readonly stream: TsxChunkSource
      readonly components: CatalogRegistry<NoInfer<C>>
      readonly initialSlots?: ReadonlyMap<
        string,
        | {
            readonly view: CompiledTsxView<NoInfer<C>>
            readonly tree: ValidatedTreeNode<NoInfer<C>>
          }
        | { readonly view?: never; readonly tree: unknown }
      >
      readonly placeholder?: ReactNode
      readonly errorFallback?:
        ReactNode | ((id: string, error: RenderErrorInfo) => ReactNode)
      readonly onSectionError?: (id: string, error: RenderErrorInfo) => void
    }

function isJsxKey(value: unknown): value is string | number {
  return (
    typeof value === "string" ||
    (typeof value === "number" && Number.isFinite(value))
  )
}

function diagnosticText(text: string): string {
  const limit = 1024
  const escaped = text
    .slice(0, limit + 1)
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (char) => {
      const code = char.codePointAt(0)!
      const hex = code.toString(16)
      return code <= 0xffff ? `\\u${hex.padStart(4, "0")}` : `\\u{${hex}}`
    })
  return escaped.length <= limit ? escaped : `${escaped.slice(0, limit - 1)}…`
}

export {
  CatalogError,
  catalogErrorNodes,
  catalogs,
  diagnosticText,
  elementSources,
  isJsxKey,
  SLOT_ID,
  TsxSectionError,
  validateSlotIds,
  withAbort,
}
export type {
  JsxElementSpan,
  AcceptedSlot,
  Action,
  ActionDescriptor,
  ActionPropSchema,
  BuiltinPropSchema,
  Command,
  CommandPropSchema,
  CommandSpec,
  Catalog,
  CatalogCommand,
  CatalogComponentProps,
  CatalogConfig,
  CatalogDescription,
  ComponentInfo,
  CatalogErrorCode,
  CatalogRegistry,
  CatalogRenderOptions,
  CompiledTsxView,
  CompileTsxOptions,
  ComponentSchema,
  DispatchOrigin,
  DashboardGenerateContext,
  DashboardResolveEvent,
  DashboardResolveOptions,
  DashboardResolveResult,
  DashboardSlotSpec,
  InferShape,
  InferInput,
  InferInputShape,
  InferProp,
  NodeAttributes,
  OptionalPropSchema,
  ParseTsxSectionsOptions,
  PropInfo,
  PropSchema,
  PropShape,
  ReactRegistry,
  RenderErrorInfo,
  RenderResult,
  RenderTreeOptions,
  SafeUrlOptions,
  SectionEvent,
  SectionStreamProps,
  StatefulTsxView,
  StatelessTsxView,
  StreamTsxOptions,
  StreamTsxViewOptions,
  Ts0ViewProps,
  TreeLimits,
  TsxChunkSource,
  TsxChunks,
  TsxSection,
  ValidatedElementNode,
  ValidatedTreeNode,
  ViewStreamEvent,
}
