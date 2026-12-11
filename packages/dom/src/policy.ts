import {
  DomError,
  type AttrSpec,
  type CssVarSpec,
  type Data,
  type DomEvent,
  type DomErrorCode,
  type DomErrorLocation,
  type DomPolicy,
  type SlotRef,
  type SlotSchema,
  type ValidatedSlotPatch,
  type ValidatedViewMap,
} from "./types.js"

const DEFAULT_MAX_SLOTS = 256
const DEFAULT_MAX_TEXT_LENGTH = 2_048
const DEFAULT_MAX_ATTR_LENGTH = 512
const DEFAULT_MAX_VIEW_CODE_UNITS = 65_536

const CSS_VAR_RE = /^--[A-Za-z0-9_-]+$/

/** Attribute names forbidden unconditionally, even if listed in a slot schema. */
const FORBIDDEN_ATTRS: ReadonlySet<string> = new Set([
  "__proto__",
  "constructor",
  "srcdoc",
  "innerhtml",
  "outerhtml",
  "dangerouslysetinnerhtml",
  "contenteditable",
  "formaction",
  "style",
  "href",
  "src",
  "srcset",
  "action",
  "xlink:href",
  "form",
  "ping",
  "target",
  "xmlns",
  "is",
  "data",
  "poster",
  "background",
])

/** Attributes, besides `data-*` and most `aria-*`, that take a free string. */
const FREE_STRING_ATTRS: ReadonlySet<string> = new Set([
  "alt",
  "label",
  "placeholder",
  "role",
  "title",
  "value",
])

/** ARIA attributes that reference other elements by ID. */
const ARIA_IDREF_ATTRS: ReadonlySet<string> = new Set([
  "aria-actions",
  "aria-activedescendant",
  "aria-controls",
  "aria-describedby",
  "aria-details",
  "aria-errormessage",
  "aria-flowto",
  "aria-labelledby",
  "aria-owns",
])

const VALID_INPUT_TAGS: ReadonlySet<string> = new Set([
  "INPUT",
  "TEXTAREA",
  "SELECT",
])

function isPlainRecord(val: unknown): val is Record<string, unknown> {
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

function assertSafeRecord(
  val: unknown,
  code: DomErrorCode,
  label: string,
  location?: DomErrorLocation
): Record<string, unknown> {
  if (!isPlainRecord(val)) {
    throw new DomError(code, `${label} must be a plain object.`, location)
  }
  assertSafeKeys(val, code, label, location)
  return val
}

function assertSafeKeys(
  val: Record<string, unknown>,
  code: DomErrorCode,
  label: string,
  location?: DomErrorLocation
): void {
  const keys = Reflect.ownKeys(val)
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]!
    if (typeof key === "symbol") {
      throw new DomError(code, `${label} cannot contain symbol keys.`, location)
    }
    if (key === "__proto__") {
      throw new DomError(code, `${label} cannot use "__proto__".`, {
        ...location,
        path: [...(location?.path ?? []), key],
      })
    }
    const desc = Object.getOwnPropertyDescriptor(val, key)
    if (desc !== undefined && !Object.hasOwn(desc, "value")) {
      throw new DomError(
        code,
        `${label} field ${quotedName(key)} must be a data property.`,
        { ...location, path: [...(location?.path ?? []), key] }
      )
    }
  }
}

function quotedName(name: string): string {
  const clipped = name.slice(0, 64)
  const escaped = JSON.stringify(clipped).replace(
    /[\x7f-\x9f\u2028\u2029]/g,
    (char) => "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0")
  )
  return name.length > 64 ? escaped + "…" : escaped
}

function viewLocation(slot?: SlotRef, ...fields: string[]): DomErrorLocation {
  return {
    phase: "view",
    slot,
    path: slot === undefined ? [] : [slot, ...fields],
  }
}

function failView(
  code: DomErrorCode,
  message: string,
  slot?: SlotRef,
  ...fields: string[]
): never {
  throw new DomError(code, message, viewLocation(slot, ...fields))
}

function allowedValues(values: Iterable<string>): string {
  const display: string[] = []
  for (const value of values) {
    if (display.length === 10) {
      return `${display.join(", ")}, …`
    }
    display.push(quotedName(value))
  }
  return display.join(", ") || "none"
}

function isForbiddenAttrName(attr: string): boolean {
  const lower = attr.toLowerCase()
  return lower.startsWith("on") || FORBIDDEN_ATTRS.has(lower)
}

function acceptsFreeString(attr: string): boolean {
  const lower = attr.toLowerCase()
  return (
    lower.startsWith("data-") ||
    (lower.startsWith("aria-") && !ARIA_IDREF_ATTRS.has(lower)) ||
    FREE_STRING_ATTRS.has(lower)
  )
}

function validateAttrSpec(
  slot: SlotRef,
  name: string,
  value: unknown
): AttrSpec {
  if (value === "string") {
    // Forbidden names keep failing on use, so a patch reports them.
    if (!acceptsFreeString(name) && !isForbiddenAttrName(name)) {
      failView(
        "INVALID_INPUT",
        `Attribute ${quotedName(name)} cannot take a free string. Declare an enum of the values the host allows.`,
        slot,
        "attrs",
        name
      )
    }
    return value
  }
  if (value === "boolean" || value === "number" || value === "tabindex") {
    return value
  }
  const spec = assertSafeRecord(
    value,
    "INVALID_INPUT",
    `Schema for attribute ${quotedName(name)}`,
    viewLocation(slot, "attrs", name)
  )
  if (Object.hasOwn(spec, "enum")) {
    const values: unknown = spec.enum
    if (
      !Array.isArray(values) ||
      values.length === 0 ||
      Object.hasOwn(spec, "type")
    ) {
      failView(
        "INVALID_INPUT",
        `Attribute ${quotedName(name)} schema enum must be a non-empty array of strings.`,
        slot,
        "attrs",
        name
      )
    }
    return {
      enum: Array.from({ length: values.length }, (_, i) => {
        const entry = Object.getOwnPropertyDescriptor(values, String(i))
        if (typeof entry?.value !== "string") {
          failView(
            "INVALID_INPUT",
            `Attribute ${quotedName(name)} schema enum must contain only strings.`,
            slot,
            "attrs",
            name
          )
        }
        return entry.value
      }),
    }
  }

  const { type, min, max, integer } = spec
  if (
    type !== "number" ||
    typeof min !== "number" ||
    typeof max !== "number" ||
    !Number.isFinite(min) ||
    !Number.isFinite(max) ||
    min > max ||
    (integer !== undefined && typeof integer !== "boolean") ||
    (integer === true && Math.ceil(min) > Math.floor(max))
  ) {
    failView(
      "INVALID_INPUT",
      `Attribute ${quotedName(name)} schema must use string, boolean, number, tabindex, an enum, or finite ordered numeric bounds.`,
      slot,
      "attrs",
      name
    )
  }
  return { type, min, max, integer }
}

function checkAttrConstraint(
  slot: SlotRef,
  attr: string,
  value: unknown,
  spec: AttrSpec
): void {
  if (typeof spec !== "object") {
    return
  }
  if ("enum" in spec) {
    if (typeof value !== "string" || !spec.enum.includes(value)) {
      failView(
        "INVALID_PATCH",
        `Attribute ${quotedName(attr)} on slot ${quotedName(slot)} must be one of ${allowedValues(spec.enum)}.`,
        slot,
        "attrs",
        attr
      )
    }
  } else if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < spec.min ||
    value > spec.max ||
    (spec.integer === true && !Number.isInteger(value))
  ) {
    failView(
      "INVALID_PATCH",
      `Attribute ${quotedName(attr)} on slot ${quotedName(slot)} must be ${spec.integer ? "an integer" : "a number"} from ${spec.min} to ${spec.max}.`,
      slot,
      "attrs",
      attr
    )
  }
}

function resolveSlotSchema(
  slots: Readonly<Record<string, SlotSchema>>,
  ref: SlotRef
): SlotSchema | undefined {
  if (Object.hasOwn(slots, ref)) {
    return slots[ref]
  }
  let bestPrefixLen = -1
  let bestSchema: SlotSchema | undefined
  const patterns = Object.keys(slots)
  for (let i = 0; i < patterns.length; i++) {
    const pattern = patterns[i]!
    if (!pattern.endsWith("*")) {
      continue
    }
    const prefix = pattern.slice(0, -1)
    if (
      ref.startsWith(prefix) &&
      ref.length > prefix.length &&
      prefix.length > bestPrefixLen
    ) {
      bestPrefixLen = prefix.length
      bestSchema = slots[pattern]
    }
  }
  return bestSchema
}

function formatCssVarValue(
  slot: SlotRef,
  name: string,
  raw: number,
  spec: CssVarSpec
): string {
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    failView(
      "INVALID_PATCH",
      `CSS var ${quotedName(name)} value must be a finite number.`,
      slot,
      "vars",
      name
    )
  }
  if (
    !Number.isFinite(spec.min) ||
    !Number.isFinite(spec.max) ||
    spec.min > spec.max
  ) {
    failView(
      "INVALID_INPUT",
      `CSS var ${quotedName(name)} schema bounds must be finite and ordered.`,
      slot,
      "vars",
      name
    )
  }
  let num = raw
  if (spec.integer === true) {
    const minInt = Math.ceil(spec.min)
    const maxInt = Math.floor(spec.max)
    if (minInt > maxInt) {
      failView(
        "INVALID_INPUT",
        `CSS var ${quotedName(name)} integer bounds [${spec.min}, ${spec.max}] contain no valid integer.`,
        slot,
        "vars",
        name
      )
    }
    if (spec.clamp === true) {
      num = Math.min(Math.max(num, minInt), maxInt)
      num = Math.round(num)
    } else {
      if (num < spec.min || num > spec.max) {
        failView(
          "INVALID_PATCH",
          `CSS var ${quotedName(name)} value ${num} is outside [${spec.min}, ${spec.max}].`,
          slot,
          "vars",
          name
        )
      }
      num = Math.round(num)
      if (num < spec.min || num > spec.max) {
        failView(
          "INVALID_PATCH",
          `CSS var ${quotedName(name)} rounded value ${num} is outside [${spec.min}, ${spec.max}].`,
          slot,
          "vars",
          name
        )
      }
    }
  } else if (num < spec.min || num > spec.max) {
    if (spec.clamp === true) {
      num = Math.min(Math.max(num, spec.min), spec.max)
    } else {
      failView(
        "INVALID_PATCH",
        `CSS var ${quotedName(name)} value ${num} is outside [${spec.min}, ${spec.max}].`,
        slot,
        "vars",
        name
      )
    }
  }
  if (Object.is(num, -0)) {
    num = 0
  }
  return `${num}${spec.unit ?? ""}`
}

/**
 * Validates and normalizes a slot patch against its declared `SlotSchema`.
 * The returned `bytes` count is measured in UTF-16 code units.
 */
function validateSlotPatch<S extends Data, E extends Data>(
  ref: SlotRef,
  rawPatch: unknown,
  policy: DomPolicy<S, E>
): { readonly patch: ValidatedSlotPatch; readonly bytes: number } {
  if (typeof ref !== "string" || ref.length === 0 || ref === "__proto__") {
    failView(
      "INVALID_VIEW",
      'SlotRef must be a non-empty string other than "__proto__".',
      typeof ref === "string" ? ref : undefined
    )
  }
  const schema = resolveSlotSchema(policy.slots, ref)
  if (!schema) {
    failView(
      "INVALID_PATCH",
      `Slot ${quotedName(ref)} is not permitted by policy. Allowed slots are ${allowedValues(Object.keys(policy.slots))}.`,
      ref
    )
  }

  const patchObj = assertSafeRecord(
    rawPatch,
    "INVALID_PATCH",
    `Patch for ${quotedName(ref)}`,
    viewLocation(ref)
  )
  const allowedAttrs = new Map<string, AttrSpec>()
  if (schema.attrs !== undefined) {
    const attrSpecs = assertSafeRecord(
      schema.attrs,
      "INVALID_INPUT",
      `Attribute schema for ${quotedName(ref)}`,
      viewLocation(ref, "attrs")
    )
    for (const [name, spec] of Object.entries(attrSpecs)) {
      allowedAttrs.set(name, validateAttrSpec(ref, name, spec))
    }
  }

  const maxAttrLen = policy.maxAttrLength ?? DEFAULT_MAX_ATTR_LENGTH
  const maxTextLen =
    typeof schema.text === "object" && schema.text !== null
      ? (schema.text.maxLength ??
        policy.maxTextLength ??
        DEFAULT_MAX_TEXT_LENGTH)
      : (policy.maxTextLength ?? DEFAULT_MAX_TEXT_LENGTH)

  let bytes = ref.length
  const cleanAttrs: Record<string, string | boolean> = {}
  const cleanVars: Record<string, string> = {}
  let cleanText: string | undefined

  const patchKeys = Object.keys(patchObj)
  for (let i = 0; i < patchKeys.length; i++) {
    const k = patchKeys[i]!
    if (k !== "attrs" && k !== "vars" && k !== "text") {
      failView(
        "INVALID_PATCH",
        `Unsupported patch section ${quotedName(k)} for slot ${quotedName(ref)}. Allowed sections are attrs, vars, and text.`,
        ref,
        k
      )
    }
  }

  if (patchObj.attrs !== undefined) {
    const rawAttrs = assertSafeRecord(
      patchObj.attrs,
      "INVALID_PATCH",
      `attrs for ${quotedName(ref)}`,
      viewLocation(ref, "attrs")
    )
    const attrKeys = Object.keys(rawAttrs)
    for (let i = 0; i < attrKeys.length; i++) {
      const attr = attrKeys[i]!
      const val = rawAttrs[attr]
      if (val === undefined) {
        continue
      }
      if (isForbiddenAttrName(attr)) {
        failView(
          "INVALID_PATCH",
          `Attribute ${quotedName(attr)} is forbidden on slot ${quotedName(ref)}.`,
          ref,
          "attrs",
          attr
        )
      }
      const expectedType = allowedAttrs.get(attr)
      if (expectedType === undefined) {
        failView(
          "INVALID_PATCH",
          `Attribute ${quotedName(attr)} is not in schema for slot ${quotedName(ref)}. Allowed attributes are ${allowedValues([...allowedAttrs.keys()].filter((name) => !isForbiddenAttrName(name)))}.`,
          ref,
          "attrs",
          attr
        )
      }

      checkAttrConstraint(ref, attr, val, expectedType)
      if (attr.toLowerCase() === "tabindex" || expectedType === "tabindex") {
        if (val === 0 || val === "0") {
          cleanAttrs[attr] = "0"
          bytes += attr.length + 1
        } else if (val === -1 || val === "-1") {
          cleanAttrs[attr] = "-1"
          bytes += attr.length + 2
        } else {
          failView(
            "INVALID_PATCH",
            `Attribute ${quotedName(attr)} on ${quotedName(ref)} must be 0 or -1.`,
            ref,
            "attrs",
            attr
          )
        }
      } else if (expectedType === "boolean") {
        if (val === true || val === "") {
          cleanAttrs[attr] = true
          bytes += attr.length + 1
        } else if (val === false) {
          continue
        } else {
          failView(
            "INVALID_PATCH",
            `Boolean attribute ${quotedName(attr)} on ${quotedName(ref)} expects boolean or "".`,
            ref,
            "attrs",
            attr
          )
        }
      } else if (
        expectedType === "number" ||
        (typeof expectedType === "object" && "type" in expectedType)
      ) {
        if (typeof val !== "number" || !Number.isFinite(val)) {
          failView(
            "INVALID_PATCH",
            `Numeric attribute ${quotedName(attr)} on ${quotedName(ref)} must be a finite number.`,
            ref,
            "attrs",
            attr
          )
        }
        const s = String(val)
        cleanAttrs[attr] = s
        bytes += attr.length + s.length
      } else {
        if (typeof val !== "string" || val.includes("\0")) {
          failView(
            "INVALID_PATCH",
            `String attribute ${quotedName(attr)} on ${quotedName(ref)} must be a string without NUL characters.`,
            ref,
            "attrs",
            attr
          )
        }
        if (val.length > maxAttrLen) {
          failView(
            "BUDGET_EXCEEDED",
            `Attribute ${quotedName(attr)} on ${quotedName(ref)} exceeds length limit ${maxAttrLen}.`,
            ref,
            "attrs",
            attr
          )
        }
        cleanAttrs[attr] = val
        bytes += attr.length + val.length
      }
    }
  }

  if (patchObj.vars !== undefined) {
    const rawVars = assertSafeRecord(
      patchObj.vars,
      "INVALID_PATCH",
      `vars for ${quotedName(ref)}`,
      viewLocation(ref, "vars")
    )
    const allowedVars = schema.vars
    const varKeys = Object.keys(rawVars)
    for (let i = 0; i < varKeys.length; i++) {
      const varName = varKeys[i]!
      const rawVal = rawVars[varName]
      if (rawVal === undefined) {
        continue
      }
      if (!CSS_VAR_RE.test(varName)) {
        failView(
          "INVALID_PATCH",
          `Invalid CSS custom property name ${quotedName(varName)}. Use names such as "--gap" containing only letters, digits, underscores, and hyphens after "--".`,
          ref,
          "vars",
          varName
        )
      }
      const spec =
        allowedVars !== undefined && Object.hasOwn(allowedVars, varName)
          ? allowedVars[varName]
          : undefined
      if (spec === undefined) {
        failView(
          "INVALID_PATCH",
          `CSS var ${quotedName(varName)} is not in schema for slot ${quotedName(ref)}. Allowed vars are ${allowedValues(allowedVars ? Object.keys(allowedVars) : [])}.`,
          ref,
          "vars",
          varName
        )
      }
      const formatted = formatCssVarValue(ref, varName, rawVal as number, spec)
      cleanVars[varName] = formatted
      bytes += varName.length + formatted.length
    }
  }

  if (patchObj.text !== undefined) {
    if (!schema.text) {
      failView(
        "INVALID_PATCH",
        `Patch field "text" is not permitted for slot ${quotedName(ref)}.`,
        ref,
        "text"
      )
    }
    if (typeof patchObj.text !== "string" || patchObj.text.includes("\0")) {
      failView(
        "INVALID_PATCH",
        `Patch field "text" for slot ${quotedName(ref)} must be a string without NUL characters.`,
        ref,
        "text"
      )
    }
    if (patchObj.text.length > maxTextLen) {
      failView(
        "BUDGET_EXCEEDED",
        `Patch field "text" for slot ${quotedName(ref)} exceeds length limit ${maxTextLen}.`,
        ref,
        "text"
      )
    }
    cleanText = patchObj.text
    bytes += cleanText.length
  }

  const patch: ValidatedSlotPatch = Object.freeze({
    attrs: Object.freeze(cleanAttrs),
    vars: Object.freeze(cleanVars),
    ...(cleanText !== undefined ? { text: cleanText } : {}),
  })

  return { patch, bytes }
}

/** Validates an entire guest view projection before committing DOM writes. */
function validateView<S extends Data, E extends Data>(
  rawView: unknown,
  policy: DomPolicy<S, E>
): ValidatedViewMap {
  if (!isPlainRecord(rawView)) {
    failView("INVALID_VIEW", "view must be a plain object.")
  }
  const keys = Object.keys(rawView)
  const maxSlots = policy.maxSlots ?? DEFAULT_MAX_SLOTS
  if (keys.length > maxSlots) {
    failView(
      "BUDGET_EXCEEDED",
      `View slot count ${keys.length} exceeds limit of ${maxSlots}.`
    )
  }
  assertSafeKeys(rawView, "INVALID_VIEW", "view", viewLocation())

  const maxCodeUnits = policy.maxTotalViewBytes ?? DEFAULT_MAX_VIEW_CODE_UNITS
  let totalCodeUnits = 0
  const validated: Record<string, ValidatedSlotPatch> = {}

  for (let i = 0; i < keys.length; i++) {
    const ref = keys[i]!
    const rawPatch = rawView[ref]
    if (rawPatch === undefined) {
      continue
    }
    const { patch, bytes } = validateSlotPatch(ref, rawPatch, policy)
    totalCodeUnits += bytes
    if (totalCodeUnits > maxCodeUnits) {
      failView(
        "BUDGET_EXCEEDED",
        `Total view payload exceeds budget of ${maxCodeUnits} UTF-16 code units.`,
        ref
      )
    }
    validated[ref] = patch
  }

  return Object.freeze(validated)
}

function finiteNumberOrZero(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0
}

/**
 * Projects a raw browser or headless event into a plain, frozen `DomEvent`.
 * A supplied `boundNode` gates keyboard and pointer payloads to its subtree.
 * Without one, the payload follows the event type and `selfRef` only sets
 * `isSelf`, because a headless or unbound event has no ownership edge to test.
 * Reads a bound form value only for a self event.
 */
function normalizeDomEvent(
  raw: {
    readonly type: string
    readonly key?: unknown
    readonly shiftKey?: unknown
    readonly ctrlKey?: unknown
    readonly metaKey?: unknown
    readonly altKey?: unknown
    readonly button?: unknown
    readonly clientX?: unknown
    readonly clientY?: unknown
    readonly value?: unknown
    readonly cancelable?: unknown
    readonly target?: unknown
    readonly targetRef?: unknown
  },
  context?: {
    readonly boundNode?: unknown
    readonly selfRef?: SlotRef
    readonly allowValue?: boolean
  }
): DomEvent {
  if (!raw || typeof raw !== "object" || typeof raw.type !== "string") {
    throw new DomError("INVALID_INPUT", "Event must have a string type.", {
      phase: "input",
      path: ["type"],
    })
  }

  const type = raw.type
  const isKeyboard = type === "keydown" || type === "keyup"
  const isPointer =
    type === "pointerdown" ||
    type === "pointermove" ||
    type === "pointerup" ||
    type === "click" ||
    type === "mousedown" ||
    type === "mouseup"
  const isValueEvent = type === "input" || type === "change"

  const bound = context?.boundNode as
    | {
        readonly tagName?: unknown
        readonly value?: unknown
        contains?(target: unknown): boolean
      }
    | null
    | undefined
  const isSelf =
    bound != null
      ? raw.target === bound
      : context?.selfRef !== undefined && raw.targetRef === context.selfRef
  // Only a supplied bound node establishes ownership. Headless and unbound
  // projections keep the payload their event type carries.
  let inScope = bound == null || isSelf
  if (!inScope && bound != null && raw.target != null) {
    try {
      // The property read and the call share one guard: a host getter may throw.
      const contains = bound.contains
      if (
        typeof contains === "function" &&
        contains.call(bound, raw.target) === true
      ) {
        inScope = true
      }
    } catch {
      // Browser event targets need not be Nodes.
    }
  }

  let value = ""
  if (isValueEvent && inScope && isSelf) {
    if (
      bound != null &&
      typeof bound.tagName === "string" &&
      VALID_INPUT_TAGS.has(bound.tagName.toUpperCase()) &&
      typeof bound.value === "string"
    ) {
      value = bound.value
    } else if (context?.allowValue === true && typeof raw.value === "string") {
      value = raw.value
    }
  }

  // A host owns every form control. Its characters reach the guest only when the
  // projection is bound to the field itself, matching the value rule above.
  const targetTag = (raw.target as { readonly tagName?: unknown } | null)
    ?.tagName
  const foreignField =
    !isSelf &&
    typeof targetTag === "string" &&
    VALID_INPUT_TAGS.has(targetTag.toUpperCase())

  return Object.freeze({
    type,
    key:
      inScope && !foreignField && isKeyboard && typeof raw.key === "string"
        ? raw.key
        : "",
    shiftKey: inScope && (isKeyboard || isPointer) && Boolean(raw.shiftKey),
    ctrlKey: inScope && (isKeyboard || isPointer) && Boolean(raw.ctrlKey),
    metaKey: inScope && (isKeyboard || isPointer) && Boolean(raw.metaKey),
    altKey: inScope && (isKeyboard || isPointer) && Boolean(raw.altKey),
    button: inScope && isPointer ? finiteNumberOrZero(raw.button) : 0,
    clientX: inScope && isPointer ? finiteNumberOrZero(raw.clientX) : 0,
    clientY: inScope && isPointer ? finiteNumberOrZero(raw.clientY) : 0,
    value,
    isSelf,
    cancelable: Boolean(raw.cancelable),
  })
}

export {
  allowedValues,
  assertSafeRecord,
  normalizeDomEvent,
  quotedName,
  resolveSlotSchema,
  validateSlotPatch,
  validateView,
}
