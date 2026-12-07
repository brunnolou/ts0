import {
  lengthStyleProperties,
  restrictedStyleProperties,
  styleProperties,
} from "./style-properties.js"
import { StyleError, verifyValue } from "./values.js"

type StyleDeclarations = Readonly<Record<string, string | number | null>>
type StyleContext = { readonly slot?: string; readonly element?: string }
type StylePolicy = (
  declarations: StyleDeclarations,
  context?: StyleContext
) => StyleDeclarations | null
type StyleOptions = {
  readonly policy?: StylePolicy
  readonly context?: StyleContext
  readonly maxDeclarations?: number
  readonly maxLength?: number
}

const MAX_DECLARATIONS = 128
const MAX_LENGTH = 16_384
const supported = new Set([...styleProperties, ...lengthStyleProperties])
const restricted = new Set(restrictedStyleProperties)
const lengths = new Set(lengthStyleProperties)
const unitless = new Set(
  "animation-iteration-count aspect-ratio border-image-outset border-image-slice border-image-width box-flex box-flex-group box-ordinal-group column-count columns fill-opacity flex flex-grow flex-positive flex-shrink flex-negative flex-order flood-opacity font-weight grid-area grid-row grid-row-end grid-row-span grid-row-start grid-column grid-column-end grid-column-span grid-column-start line-clamp line-height opacity order orphans scale stop-opacity stroke-dasharray stroke-dashoffset stroke-miterlimit stroke-opacity stroke-width tab-size widows z-index zoom".split(
    " "
  )
)

function limit(value: number | undefined, max: number) {
  if (value === undefined) {
    return max
  }
  if (!Number.isSafeInteger(value) || value < 1 || value > max) {
    throw new StyleError(
      "STYLE_LIMIT",
      `CSS limits must be between 1 and ${max}.`
    )
  }
  return value
}

function nameOf(key: string) {
  if (
    key === "__proto__" ||
    key.length > 128 ||
    !/^(?:--[-\w]+|-?[a-zA-Z][\w-]*)$/.test(key)
  ) {
    throw new StyleError("INVALID_STYLE", "Invalid CSS property name.")
  }
  if (key.startsWith("--")) {
    return key
  }
  const lower = key.toLowerCase()
  if (key.includes("-") || supported.has(lower) || restricted.has(lower)) {
    return lower
  }
  const normalized = key
    .replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
    .replace(/^(ms|webkit|moz|o)-/, "-$1-")
  if (normalized.length > 128) {
    throw new StyleError("INVALID_STYLE", "Invalid CSS property name.")
  }
  return normalized
}

function checkSize(size: number, max: number) {
  if (size > max) {
    throw new StyleError("STYLE_LIMIT", `Inline CSS exceeds ${max} characters.`)
  }
}

function readStyle(input: unknown, maxDeclarations: number, maxLength: number) {
  const result: Record<string, string | number | null> = Object.create(null)
  let count = 0
  let size = 0
  function add(key: string, value: unknown) {
    if (++count > maxDeclarations) {
      throw new StyleError(
        "STYLE_LIMIT",
        `Inline CSS exceeds ${maxDeclarations} declarations.`
      )
    }
    const name = nameOf(key)
    if (typeof input === "string" && Object.hasOwn(result, name)) {
      throw new StyleError(
        "INVALID_STYLE",
        `Duplicate CSS property "${name}". Use one declaration per property.`
      )
    }
    if (
      value !== null &&
      typeof value !== "string" &&
      (typeof value !== "number" || !Number.isFinite(value))
    ) {
      throw new StyleError(
        "INVALID_STYLE",
        "CSS values must be strings, finite numbers or null."
      )
    }
    size +=
      Math.max(key.length, name.length) +
      (value === null ? 0 : String(value).length) +
      2
    checkSize(size, maxLength + 1)
    if (typeof value === "string") {
      verifyValue(value)
      if (
        (!supported.has(name) || restricted.has(name)) &&
        /["'(]/.test(value)
      ) {
        throw new StyleError(
          "UNSAFE_VALUE",
          `Property "${name}" cannot contain quotes or functions.`
        )
      }
      value = value.trim()
    }
    result[name] = value as string | number | null
  }

  if (typeof input === "string") {
    checkSize(input.length, maxLength)
    for (const declaration of input.split(";")) {
      if (!declaration.trim()) {
        continue
      }
      const colon = declaration.indexOf(":")
      if (colon < 0) {
        throw new StyleError(
          "INVALID_STYLE",
          "CSS declarations require a property and a colon."
        )
      }
      add(declaration.slice(0, colon).trim(), declaration.slice(colon + 1))
    }
  } else {
    if (
      typeof input !== "object" ||
      input === null ||
      Array.isArray(input) ||
      ![null, Object.prototype].includes(Object.getPrototypeOf(input))
    ) {
      throw new StyleError(
        "INVALID_STYLE",
        "Expected a plain style declaration map."
      )
    }
    const keys = Reflect.ownKeys(input)
    if (keys.length > maxDeclarations) {
      throw new StyleError(
        "STYLE_LIMIT",
        `Inline CSS exceeds ${maxDeclarations} declarations.`
      )
    }
    for (const key of keys) {
      const field = Object.getOwnPropertyDescriptor(input, key)
      if (typeof key !== "string" || !field || !Object.hasOwn(field, "value")) {
        throw new StyleError(
          "INVALID_STYLE",
          "Style maps require string keys and data properties."
        )
      }
      add(key, field.value)
    }
  }
  return Object.freeze(result)
}

function defaultStylePolicy(
  input: string | StyleDeclarations | null
): StyleDeclarations | null {
  if (input === null) {
    return null
  }
  const declarations = readStyle(input, MAX_DECLARATIONS, MAX_LENGTH)
  return checkKnown(declarations)
}

function checkKnown(declarations: StyleDeclarations) {
  for (const name of Object.keys(declarations)) {
    if (
      !name.startsWith("--") &&
      !supported.has(name) &&
      !restricted.has(name)
    ) {
      throw new StyleError(
        "DISALLOWED_PROPERTY",
        `Unknown CSS property "${name}".`
      )
    }
  }
  return declarations
}

function sanitizeStyle(
  input: string | StyleDeclarations | null | undefined,
  options?: StyleOptions
): StyleDeclarations | null {
  if (input == null) {
    return null
  }
  const maxDeclarations = limit(options?.maxDeclarations, MAX_DECLARATIONS)
  const maxLength = limit(options?.maxLength, MAX_LENGTH)
  const declarations = readStyle(input, maxDeclarations, maxLength)
  const policy = options?.policy
  if (!policy || policy === defaultStylePolicy) {
    return checkKnown(declarations)
  }
  const output = policy(declarations, options?.context)
  if (output !== null && typeof output !== "object") {
    throw new StyleError(
      "INVALID_STYLE",
      "A style policy must return a declaration map or null."
    )
  }
  return output === null ? null : readStyle(output, maxDeclarations, maxLength)
}

function formatStyle(
  declarations: StyleDeclarations | null | undefined,
  options?: { maxLength?: number }
): string | undefined {
  if (declarations == null) {
    return undefined
  }
  const maxLength = limit(options?.maxLength, MAX_LENGTH)
  const entries = []
  for (const [name, value] of Object.entries(
    readStyle(declarations, MAX_DECLARATIONS, maxLength)
  )) {
    if (value !== null && value !== "") {
      const bare = name.replace(/^-(ms|webkit|moz|o)-/, "")
      const needsUnit =
        typeof value === "number" &&
        value !== 0 &&
        !name.startsWith("--") &&
        !unitless.has(bare) &&
        (lengths.has(name) || lengths.has(bare))
      entries.push(`${name}:${value}${needsUnit ? "px" : ""}`)
    }
  }
  const serialized = entries.join(";")
  checkSize(serialized.length, maxLength)
  return serialized || undefined
}

function styleAttribute(
  input: string | StyleDeclarations | null | undefined,
  options?: StyleOptions
): string | undefined {
  return formatStyle(sanitizeStyle(input, options), options)
}

export { defaultStylePolicy, formatStyle, sanitizeStyle, styleAttribute }
export type { StyleContext, StyleDeclarations, StyleOptions, StylePolicy }
