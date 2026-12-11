// Keep the standalone driver declarations structurally compatible with ts0.
type Data =
  | null
  | boolean
  | number
  | string
  | readonly Data[]
  | { readonly [key: string]: Data }

type Arg = Data | undefined
type HostFn = (...args: readonly Arg[]) => Data | void

/** Serializable, host-scoped slot identifier visible to ts0 guests. @experimental */
type SlotRef = string

/** Resolved layout writing direction for a measured slot element. @experimental */
type WritingDirection = "ltr" | "rtl"

/** Finite, read-only layout geometry snapshot returned by `measure(slot)`. @experimental */
type Box = {
  readonly left: number
  readonly top: number
  readonly clientLeft: number
  readonly clientTop: number
  readonly clientWidth: number
  readonly clientHeight: number
  readonly width: number
  readonly height: number
  readonly dir: WritingDirection
}

/** Per-slot capability grant assigned by the trusted host on `attach`. @experimental */
type SlotGrant = {
  readonly read?: boolean
  readonly write?: boolean
  readonly focus?: boolean
  readonly scroll?: boolean
}

/** Idempotent attachment handle released on slot unmount or replacement. @experimental */
type SlotLease = {
  readonly ref: SlotRef
  release(): void
}

/** Normalized, host-projected event data safe to pass into ts0 guests. @experimental */
type DomEvent = {
  readonly type: string
  readonly key: string
  readonly shiftKey: boolean
  readonly ctrlKey: boolean
  readonly metaKey: boolean
  readonly altKey: boolean
  readonly button: number
  readonly clientX: number
  readonly clientY: number
  readonly value: string
  readonly isSelf: boolean
  readonly cancelable: boolean
}

/** Origin classification for an atomic `DomScope.run` turn. @experimental */
type TurnKind = "init" | "user-event" | "resize" | "async-result"

/** Host-owned turn metadata controlling cancellation and authorized effect intents. @experimental */
type TurnInput = {
  readonly kind: TurnKind
  readonly allowedIntents?: readonly string[]
  readonly event?: DomEvent
  readonly allowDelegatedCancellation?: boolean
  readonly onPreventDefault?: () => void
}

/** Reducer output validated atomically before projection and commit. @experimental */
type StepResult<S extends Data, E extends Data> = {
  readonly state: S
  readonly effects: readonly E[]
}

/** Queued side-effect command emitted by guest code during a step turn. @experimental */
type DomCommand =
  | { readonly type: "focus"; readonly ref: SlotRef }
  | { readonly type: "scrollIntoView"; readonly ref: SlotRef }
  | { readonly type: "announce"; readonly text: string }

/** Allowed scalar attribute types in a host `SlotSchema`. @experimental */
type AttrType = "string" | "boolean" | "number" | "tabindex"

/** An attribute's scalar type or restricted set of values. @experimental */
type AttrSpec =
  | AttrType
  | { readonly enum: readonly string[] }
  | {
      readonly type: "number"
      readonly min: number
      readonly max: number
      readonly integer?: boolean
    }

/** Typed numeric CSS custom property specification formatted by the host. @experimental */
type CssVarSpec = {
  readonly min: number
  readonly max: number
  readonly unit?: string
  readonly integer?: boolean
  readonly clamp?: boolean
}

/** Finite schema defining what a guest may write to a slot. @experimental */
type SlotSchema = {
  readonly attrs?: Readonly<Record<string, AttrSpec>>
  readonly vars?: Readonly<Record<string, CssVarSpec>>
  readonly text?: boolean | { readonly maxLength?: number }
}

/** Raw patch emitted by guest view projection for one slot. @experimental */
type SlotPatch = {
  readonly attrs?: Readonly<
    Record<string, string | number | boolean | undefined>
  >
  readonly vars?: Readonly<Record<string, number | undefined>>
  readonly text?: string | undefined
}

/** Validated, sanitized slot patch ready for driver application. @experimental */
type ValidatedSlotPatch = {
  readonly attrs: Readonly<Record<string, string | boolean>>
  readonly vars: Readonly<Record<string, string>>
  readonly text?: string
}

/** Raw guest view map keyed by `SlotRef`. @experimental */
type ViewMap = Readonly<Record<SlotRef, SlotPatch>>

/** Validated, frozen view map keyed by `SlotRef`. @experimental */
type ValidatedViewMap = Readonly<Record<SlotRef, ValidatedSlotPatch>>

/** Atomically admitted turn revision returned by `DomScope.run`. @experimental */
type Revision<S extends Data, E extends Data> = {
  readonly id: number
  readonly state: S
  readonly effects: readonly E[]
  readonly view: ValidatedViewMap
  readonly commands: readonly DomCommand[]
  readonly prevented: boolean
}

/** A measurement or successfully applied driver operation. @experimental */
type DomTraceEntry =
  | { readonly op: "measure"; readonly ref: SlotRef; readonly box: Box | null }
  | {
      readonly op: "patch"
      readonly revisionId: number
      readonly ref: SlotRef
      readonly patch: ValidatedSlotPatch
    }
  | { readonly op: "clear"; readonly revisionId: number; readonly ref: SlotRef }
  | { readonly op: "focus"; readonly revisionId: number; readonly ref: SlotRef }
  | {
      readonly op: "scrollIntoView"
      readonly revisionId: number
      readonly ref: SlotRef
    }
  | {
      readonly op: "announce"
      readonly revisionId: number
      readonly text: string
    }

/** Host security and schema policy governing a `DomScope`. @experimental */
type DomPolicy<S extends Data, E extends Data> = {
  readonly slots: Readonly<Record<string, SlotSchema>>
  readonly validateState: (state: unknown) => S
  readonly validateEffect: (effect: unknown, input: TurnInput) => E
  readonly intentKind?: (effect: E) => string
  readonly maxSlots?: number
  readonly maxEffects?: number
  readonly maxMeasures?: number
  readonly maxCommands?: number
  readonly maxTextLength?: number
  readonly maxAttrLength?: number
  readonly maxAnnouncementLength?: number
  /** Total UTF-16 code units in slot refs, normalized attribute/var names and values, and text. */
  readonly maxTotalViewBytes?: number
  readonly onTrace?: (entry: DomTraceEntry) => void
  readonly onDriverError?: (err: unknown, phase: string) => void
}

/** Mutable per-attachment ownership tracking maintained by a `DomScope`. @experimental */
type SlotOwnedState = {
  attrs: Set<string>
  vars: Set<string>
  hadText: boolean
}

/** Environment driver backing `DomScope` (browser DOM or headless deterministic mock). @experimental */
type DomDriver<Node> = {
  /** Reject nodes that cannot safely receive slot patches before attaching them. */
  validateWritable?(node: Node, ref: SlotRef): void
  measure(node: Node): Box | null
  applyPatch(node: Node, patch: ValidatedSlotPatch, owned: SlotOwnedState): void
  clearOwned(node: Node, owned: SlotOwnedState): void
  focus(node: Node): void
  scrollIntoView(node: Node): void
  announce(text: string): void
  observeResize?(
    node: Node,
    ref: SlotRef,
    onResize: (ref: SlotRef, box: Box) => void
  ): () => void
  dispose?(): void
}

/** Trusted host transaction owner bridging `@ts0/core` and a driver. @experimental */
type DomScope<Node, S extends Data, E extends Data> = {
  readonly imports: Readonly<Record<string, HostFn>>
  attach(ref: SlotRef, node: Node, grant: SlotGrant): SlotLease
  observeResize(
    ref: SlotRef,
    onResize: (ref: SlotRef, box: Box) => void
  ): () => void
  run(
    input: TurnInput,
    step: () => unknown,
    projectView: (state: S) => unknown
  ): Revision<S, E>
  flush(revision: Revision<S, E>): { readonly error: unknown } | void
  currentRevision(): Revision<S, E> | null
  dispose(): void
}

/** Closed diagnostic codes thrown by `@ts0/dom`. @experimental */
type DomErrorCode =
  | "DISPOSED"
  | "REENTRY_FORBIDDEN"
  | "INTENT_DENIED"
  | "INVALID_STATE"
  | "INVALID_EFFECT"
  | "INVALID_VIEW"
  | "INVALID_PATCH"
  | "STALE_REVISION"
  | "BUDGET_EXCEEDED"
  | "INVALID_INPUT"

type DomErrorLocation = {
  readonly phase?: "input" | "step" | "view"
  readonly slot?: SlotRef
  readonly path?: readonly (string | number)[]
}

/** Structured error thrown by `@ts0/dom` policy, scope, and driver boundaries. @experimental */
class DomError extends Error {
  readonly code: DomErrorCode
  readonly phase?: DomErrorLocation["phase"]
  readonly slot?: SlotRef
  readonly path?: DomErrorLocation["path"]

  constructor(
    code: DomErrorCode,
    message: string,
    context?: DomErrorLocation,
    options?: ErrorOptions
  ) {
    super(message, options)
    this.name = "DomError"
    this.code = code
    this.phase = context?.phase
    this.slot = context?.slot
    this.path = context?.path && Object.freeze([...context.path])
  }
}

function validateBudget(
  value: unknown,
  name: string,
  path: readonly string[],
  slot?: SlotRef
): void {
  if (
    value !== undefined &&
    (typeof value !== "number" || !Number.isInteger(value) || value < 0)
  ) {
    throw new DomError(
      "INVALID_INPUT",
      `${name} must be a finite non-negative integer.`,
      { phase: "input", path, slot }
    )
  }
}

export { DomError, validateBudget }
export type {
  Arg,
  AttrSpec,
  AttrType,
  Box,
  CssVarSpec,
  Data,
  DomCommand,
  DomDriver,
  DomErrorCode,
  DomErrorLocation,
  DomEvent,
  DomPolicy,
  DomScope,
  DomTraceEntry,
  HostFn,
  Revision,
  SlotGrant,
  SlotLease,
  SlotOwnedState,
  SlotPatch,
  SlotRef,
  SlotSchema,
  StepResult,
  TurnInput,
  TurnKind,
  ValidatedSlotPatch,
  ValidatedViewMap,
  ViewMap,
  WritingDirection,
}
