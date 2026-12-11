import {
  allowedValues,
  assertSafeRecord,
  quotedName,
  validateView,
} from "./policy.js"
import {
  DomError,
  validateBudget,
  type Arg,
  type Box,
  type Data,
  type DomCommand,
  type DomDriver,
  type DomErrorCode,
  type DomPolicy,
  type DomScope,
  type DomTraceEntry,
  type HostFn,
  type Revision,
  type SlotGrant,
  type SlotLease,
  type SlotOwnedState,
  type SlotRef,
  type TurnInput,
  type ValidatedViewMap,
} from "./types.js"

const DEFAULT_MAX_MEASURES = 64
const DEFAULT_MAX_COMMANDS = 32
const DEFAULT_MAX_EFFECTS = 32
const DEFAULT_MAX_ANNOUNCEMENT_LENGTH = 256
/** Explicitly grants read, write, focus, and scroll access to one attachment. */
const FULL_SLOT_GRANT = Object.freeze({
  read: true,
  write: true,
  focus: true,
  scroll: true,
})

type SlotEntry<Node> = {
  readonly ref: SlotRef
  readonly node: Node
  readonly grant: Required<SlotGrant>
  readonly generation: number
  readonly owned: SlotOwnedState
  unobserveResize?: () => void
}

function normalizeGrant(ref: SlotRef, grant: SlotGrant): Required<SlotGrant> {
  if (grant === FULL_SLOT_GRANT) {
    return FULL_SLOT_GRANT
  }
  const record = assertSafeRecord(grant, "INVALID_INPUT", "Slot grant", {
    phase: "input",
    slot: ref,
    path: ["grant"],
  })
  const normalized = { read: false, write: false, focus: false, scroll: false }
  for (const key of Object.getOwnPropertyNames(record)) {
    const location = {
      phase: "input",
      slot: ref,
      path: ["grant", key],
    } as const
    if (!Object.hasOwn(normalized, key)) {
      throw new DomError(
        "INVALID_INPUT",
        `Unknown slot grant "${key}". Allowed flags are read, write, focus, and scroll.`,
        location
      )
    }
    const value = record[key]
    if (typeof value !== "boolean") {
      throw new DomError(
        "INVALID_INPUT",
        `Slot grant "${key}" must be true or false.`,
        location
      )
    }
    normalized[key as keyof SlotGrant] = value
  }
  return normalized
}

function stepPolicyError(
  err: unknown,
  fallbackCode: DomErrorCode,
  path: readonly (string | number)[]
): DomError {
  const domError = err instanceof DomError ? err : undefined
  return new DomError(
    domError?.code ?? fallbackCode,
    err instanceof Error ? err.message : "Policy rejected the step result.",
    {
      phase: "step",
      slot: domError?.slot,
      path: domError?.path ?? path,
    },
    { cause: err }
  )
}

function sanitizeBox(raw: Box | null): Box | null {
  if (raw === null) {
    return null
  }
  const num = (v: number): number => (Number.isFinite(v) ? v : 0)
  return Object.freeze({
    left: num(raw.left),
    top: num(raw.top),
    clientLeft: num(raw.clientLeft),
    clientTop: num(raw.clientTop),
    clientWidth: num(raw.clientWidth),
    clientHeight: num(raw.clientHeight),
    width: num(raw.width),
    height: num(raw.height),
    dir: raw.dir === "rtl" ? "rtl" : "ltr",
  })
}

function defaultIntentKind(effect: Data): string {
  if (
    effect !== null &&
    typeof effect === "object" &&
    !Array.isArray(effect) &&
    typeof (effect as Record<string, unknown>).type === "string"
  ) {
    return (effect as Record<string, string>).type
  }
  return ""
}

function isTurnKind(val: unknown): val is TurnInput["kind"] {
  return (
    val === "init" ||
    val === "user-event" ||
    val === "resize" ||
    val === "async-result"
  )
}

/**
 * Creates a scoped, fail-closed transaction boundary over a `DomDriver` and
 * `DomPolicy`, mediating `@ts0/dom` guest imports and atomic DOM updates.
 */
function createDomScope<Node, S extends Data, E extends Data>(
  driver: DomDriver<Node>,
  policy: DomPolicy<S, E>
): DomScope<Node, S, E> {
  for (const key of [
    "maxMeasures",
    "maxCommands",
    "maxEffects",
    "maxAnnouncementLength",
    "maxSlots",
    "maxTextLength",
    "maxAttrLength",
    "maxTotalViewBytes",
  ] as const) {
    validateBudget(policy[key], key, [key])
  }
  for (const [slot, schema] of Object.entries(policy.slots)) {
    if (typeof schema.text === "object" && schema.text !== null) {
      validateBudget(
        schema.text.maxLength,
        `Text maxLength for slot "${slot}"`,
        ["slots", slot, "text", "maxLength"],
        slot
      )
    }
  }

  const slots = new Map<SlotRef, SlotEntry<Node>>()
  let nextGeneration = 1
  let nextRevisionId = 1
  let disposed = false
  let running = false
  let flushing = false
  let phase: "step" | "view" | null = null
  let activeInput: TurnInput | null = null
  let measureCount = 0
  let stagedCommands: DomCommand[] = []
  let stagedPrevented = false
  let acceptedRevision: Revision<S, E> | null = null
  let flushedRevision: Revision<S, E> | null = null
  let nextCommandIndex = 0
  let lastCleanView: ValidatedViewMap = Object.freeze({})

  const maxMeasures = policy.maxMeasures ?? DEFAULT_MAX_MEASURES
  const maxCommands = policy.maxCommands ?? DEFAULT_MAX_COMMANDS
  const maxEffects = policy.maxEffects ?? DEFAULT_MAX_EFFECTS
  const maxAnnouncementLen =
    policy.maxAnnouncementLength ?? DEFAULT_MAX_ANNOUNCEMENT_LENGTH

  function assertAlive(): void {
    if (disposed) {
      throw new DomError("DISPOSED", "DomScope has been disposed.")
    }
  }

  function safeClearOwned(node: Node, owned: SlotOwnedState): void {
    try {
      driver.clearOwned(node, owned)
    } catch (err) {
      policy.onDriverError?.(err, "clearOwned")
    }
  }

  function trace(entry: DomTraceEntry): void {
    try {
      policy.onTrace?.(Object.freeze(entry))
    } catch (err) {
      try {
        policy.onDriverError?.(err, "trace")
      } catch {
        // Observability must not change the outcome of an operation.
      }
    }
  }

  function assertCommandBudget(ref?: Arg): void {
    if (stagedCommands.length >= maxCommands) {
      throw new DomError(
        "BUDGET_EXCEEDED",
        `Queued DOM commands exceed maxCommands (${maxCommands}).`,
        {
          phase: "step",
          path: ["commands"],
          slot: typeof ref === "string" ? ref : undefined,
        }
      )
    }
  }

  function attach(ref: SlotRef, node: Node, grant: SlotGrant): SlotLease {
    assertAlive()
    if (typeof ref !== "string" || ref.length === 0 || ref === "__proto__") {
      throw new DomError(
        "INVALID_INPUT",
        'SlotRef must be a non-empty string other than "__proto__".',
        { phase: "input", path: ["ref"] }
      )
    }

    const normalized = normalizeGrant(ref, grant)
    if (normalized.write) {
      driver.validateWritable?.(node, ref)
    }
    const gen = nextGeneration++
    const prev = slots.get(ref)
    let owned: SlotOwnedState = {
      attrs: new Set<string>(),
      vars: new Set<string>(),
      hadText: false,
    }

    if (prev !== undefined) {
      prev.unobserveResize?.()
      if (prev.node !== node || (prev.grant.write && !normalized.write)) {
        safeClearOwned(prev.node, prev.owned)
      }
      if (prev.node === node) {
        owned = prev.owned
      }
    }

    const entry: SlotEntry<Node> = {
      ref,
      node,
      grant: normalized,
      generation: gen,
      owned,
    }
    slots.set(ref, entry)

    return Object.freeze({
      ref,
      release(): void {
        if (disposed) {
          return
        }
        const cur = slots.get(ref)
        if (cur === undefined || cur.generation !== gen) {
          return
        }
        cur.unobserveResize?.()
        safeClearOwned(cur.node, cur.owned)
        slots.delete(ref)
      },
    })
  }

  function observeResize(
    ref: SlotRef,
    onResize: (ref: SlotRef, box: Box) => void
  ): () => void {
    assertAlive()
    const entry = slots.get(ref)
    if (!(entry?.grant.read === true) || driver.observeResize === undefined) {
      return () => {}
    }
    entry.unobserveResize?.()
    const gen = entry.generation
    const stop = driver.observeResize(entry.node, ref, (r, rawBox) => {
      if (disposed) {
        return
      }
      const cur = slots.get(r)
      if (cur === undefined || cur.generation !== gen) {
        return
      }
      const clean = sanitizeBox(rawBox)
      if (clean !== null) {
        onResize(r, clean)
      }
    })
    entry.unobserveResize = stop
    return () => {
      const cur = slots.get(ref)
      if (
        cur !== undefined &&
        cur.generation === gen &&
        cur.unobserveResize === stop
      ) {
        cur.unobserveResize = undefined
      }
      stop()
    }
  }

  const imports: Readonly<Record<string, HostFn>> = Object.freeze({
    measure(ref: Arg): Box | null {
      assertAlive()
      if (phase === null) {
        return null
      }
      measureCount += 1
      if (measureCount > maxMeasures) {
        throw new DomError(
          "BUDGET_EXCEEDED",
          `measure() call count exceeds maxMeasures (${maxMeasures}).`,
          {
            phase,
            path: ["measure"],
            slot: typeof ref === "string" ? ref : undefined,
          }
        )
      }
      if (typeof ref !== "string") {
        return null
      }
      const entry = slots.get(ref)
      const box =
        entry?.grant.read === true
          ? sanitizeBox(driver.measure(entry.node))
          : null
      trace({ op: "measure", ref, box })
      return box
    },

    focus(ref: Arg): void {
      assertAlive()
      if (phase !== "step") {
        return
      }
      assertCommandBudget(ref)
      if (typeof ref === "string" && ref.length > 0 && ref !== "__proto__") {
        stagedCommands.push(Object.freeze({ type: "focus", ref }))
      }
    },

    scrollIntoView(ref: Arg): void {
      assertAlive()
      if (phase !== "step") {
        return
      }
      assertCommandBudget(ref)
      if (typeof ref === "string" && ref.length > 0 && ref !== "__proto__") {
        stagedCommands.push(Object.freeze({ type: "scrollIntoView", ref }))
      }
    },

    preventDefault(): void {
      assertAlive()
      if (phase !== "step" || activeInput === null) {
        return
      }
      if (
        activeInput.kind === "user-event" &&
        activeInput.event?.cancelable === true
      ) {
        stagedPrevented = true
      }
    },

    announce(text: Arg): void {
      assertAlive()
      if (phase !== "step") {
        return
      }
      assertCommandBudget()
      if (typeof text !== "string") {
        return
      }
      if (text.length > maxAnnouncementLen) {
        throw new DomError(
          "BUDGET_EXCEEDED",
          `Announcement length ${text.length} exceeds maxAnnouncementLength (${maxAnnouncementLen}).`,
          { phase, path: ["commands", stagedCommands.length, "text"] }
        )
      }
      stagedCommands.push(Object.freeze({ type: "announce", text }))
    },
  })

  function run(
    input: TurnInput,
    step: () => unknown,
    projectView: (state: S) => unknown
  ): Revision<S, E> {
    assertAlive()
    if (running || flushing) {
      throw new DomError(
        "REENTRY_FORBIDDEN",
        "Cannot re-enter DomScope during an active turn or flush."
      )
    }
    if (!input || !isTurnKind(input.kind)) {
      throw new DomError(
        "INVALID_INPUT",
        'TurnInput.kind must be "init", "user-event", "resize", or "async-result".',
        { phase: "input", path: ["kind"] }
      )
    }
    if (
      input.kind === "user-event" &&
      input.event?.cancelable === true &&
      input.event.isSelf !== true &&
      input.allowDelegatedCancellation !== true
    ) {
      throw new DomError(
        "INVALID_INPUT",
        "Cancelable delegated turns require allowDelegatedCancellation.",
        { phase: "input", path: ["event"] }
      )
    }
    const suppliedIntents = input.allowedIntents
    if (suppliedIntents !== undefined && !Array.isArray(suppliedIntents)) {
      throw new DomError(
        "INVALID_INPUT",
        "allowedIntents must be an array of strings.",
        { phase: "input", path: ["allowedIntents"] }
      )
    }
    const allowedIntents = new Set(suppliedIntents)
    if (
      suppliedIntents !== undefined &&
      Array.from(allowedIntents).some((kind) => typeof kind !== "string")
    ) {
      throw new DomError(
        "INVALID_INPUT",
        "allowedIntents must be an array of strings.",
        { phase: "input", path: ["allowedIntents"] }
      )
    }

    running = true
    phase = "step"
    activeInput = input
    measureCount = 0
    stagedCommands = []
    stagedPrevented = false

    let shouldInvokePreventDefault = false
    let revision: Revision<S, E>

    try {
      const stepOut = assertSafeRecord(
        step(),
        "INVALID_STATE",
        "step() result",
        { phase: "step", path: [] }
      )
      if (!Object.hasOwn(stepOut, "state")) {
        throw new DomError(
          "INVALID_STATE",
          'step() result must contain a "state" field.',
          { phase: "step", path: ["state"] }
        )
      }
      const effects = Object.hasOwn(stepOut, "effects")
        ? stepOut.effects
        : undefined
      if (!Array.isArray(effects)) {
        throw new DomError(
          "INVALID_STATE",
          'step() result field "effects" must be an array.',
          { phase: "step", path: ["effects"] }
        )
      }
      let validatedState: S
      try {
        validatedState = policy.validateState(stepOut.state)
      } catch (err) {
        throw stepPolicyError(err, "INVALID_STATE", ["state"])
      }
      if (effects.length > maxEffects) {
        throw new DomError(
          "BUDGET_EXCEEDED",
          `Effect count ${effects.length} exceeds budget of ${maxEffects}.`,
          { phase: "step", path: ["effects"] }
        )
      }

      const validatedEffects: E[] = []
      for (let i = 0; i < effects.length; i++) {
        const entry = Object.getOwnPropertyDescriptor(effects, i)
        if (
          entry === undefined ||
          !Object.hasOwn(entry, "value") ||
          !entry.enumerable
        ) {
          throw new DomError(
            "INVALID_EFFECT",
            `effects[${i}] must be an enumerable data entry.`,
            { phase: "step", path: ["effects", i] }
          )
        }
        let eff: E
        let kind: string
        try {
          eff = policy.validateEffect(entry.value, input)
          kind = policy.intentKind
            ? policy.intentKind(eff)
            : defaultIntentKind(eff)
        } catch (err) {
          throw stepPolicyError(err, "INVALID_EFFECT", ["effects", i])
        }
        if (!allowedIntents.has(kind)) {
          throw new DomError(
            "INTENT_DENIED",
            `Intent ${quotedName(kind)} is not permitted for turn "${input.kind}". Allowed intents are ${allowedValues(allowedIntents)}.`,
            { phase: "step", path: ["effects", i] }
          )
        }
        validatedEffects.push(eff)
      }

      phase = "view"
      const rawView = projectView(validatedState)
      const validatedView = validateView(rawView, policy)

      revision = Object.freeze({
        id: nextRevisionId++,
        state: validatedState,
        effects: Object.freeze(validatedEffects),
        view: validatedView,
        commands: Object.freeze(stagedCommands),
        prevented: stagedPrevented,
      })
      acceptedRevision = revision
      nextCommandIndex = 0
      shouldInvokePreventDefault = stagedPrevented
    } finally {
      phase = null
      activeInput = null
      stagedCommands = []
      stagedPrevented = false
      running = false
    }

    if (shouldInvokePreventDefault) {
      input.onPreventDefault?.()
    }

    return revision
  }

  function reconcileLastCleanView(): void {
    for (const [ref, entry] of slots) {
      if (entry.grant.write !== true) {
        continue
      }
      try {
        const prevPatch = Object.hasOwn(lastCleanView, ref)
          ? lastCleanView[ref]
          : undefined
        if (prevPatch !== undefined) {
          driver.applyPatch(entry.node, prevPatch, entry.owned)
        } else {
          driver.clearOwned(entry.node, entry.owned)
        }
      } catch {
        // Best-effort rollback when recovering from an earlier driver error.
      }
    }
  }

  function flush(revision: Revision<S, E>): { readonly error: unknown } | void {
    assertAlive()
    if (running || flushing) {
      throw new DomError(
        "REENTRY_FORBIDDEN",
        "Cannot flush DomScope during an active turn or flush."
      )
    }
    if (acceptedRevision === null || revision !== acceptedRevision) {
      const revId =
        revision !== null &&
        typeof revision === "object" &&
        typeof (revision as { id?: unknown }).id === "number"
          ? revision.id
          : "unknown"
      throw new DomError(
        "STALE_REVISION",
        `Revision ${revId} is stale or unknown.`
      )
    }
    if (flushedRevision === revision) {
      return
    }

    flushing = true
    const revisionId = revision.id
    try {
      for (const [ref, entry] of slots) {
        if (entry.grant.write !== true) {
          continue
        }
        const patch = Object.hasOwn(revision.view, ref)
          ? revision.view[ref]
          : undefined
        if (patch !== undefined) {
          driver.applyPatch(entry.node, patch, entry.owned)
          trace({ op: "patch", revisionId, ref, patch })
        } else {
          driver.clearOwned(entry.node, entry.owned)
          trace({ op: "clear", revisionId, ref })
        }
      }

      while (nextCommandIndex < revision.commands.length) {
        const cmd = revision.commands[nextCommandIndex]!
        // A driver that throws may already have applied this command.
        nextCommandIndex += 1
        if (cmd.type === "focus") {
          const entry = slots.get(cmd.ref)
          if (entry?.grant.focus === true) {
            driver.focus(entry.node)
            trace({ op: "focus", revisionId, ref: cmd.ref })
          }
        } else if (cmd.type === "scrollIntoView") {
          const entry = slots.get(cmd.ref)
          if (entry?.grant.scroll === true) {
            driver.scrollIntoView(entry.node)
            trace({ op: "scrollIntoView", revisionId, ref: cmd.ref })
          }
        } else {
          driver.announce(cmd.text)
          trace({ op: "announce", revisionId, text: cmd.text })
        }
      }

      flushedRevision = revision
      lastCleanView = revision.view
    } catch (err) {
      reconcileLastCleanView()
      if (policy.onDriverError !== undefined) {
        try {
          policy.onDriverError(err, "flush")
          return { error: err }
        } catch {
          // Preserve the driver failure even when its observer fails.
        }
      }
      throw err
    } finally {
      flushing = false
    }
  }

  function currentRevision(): Revision<S, E> | null {
    return acceptedRevision
  }

  function dispose(): void {
    if (disposed) {
      return
    }
    disposed = true
    for (const entry of slots.values()) {
      entry.unobserveResize?.()
      safeClearOwned(entry.node, entry.owned)
    }
    slots.clear()
    acceptedRevision = null
    flushedRevision = null
    try {
      driver.dispose?.()
    } catch (err) {
      policy.onDriverError?.(err, "dispose")
    }
  }

  return Object.freeze({
    imports,
    attach,
    observeResize,
    run,
    flush,
    currentRevision,
    dispose,
  })
}

export { createDomScope, FULL_SLOT_GRANT }
