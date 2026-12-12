import type { Data } from "@ts0/core"
import { isReusableData } from "./compile-view.js"
import {
  CatalogError,
  catalogErrorNodes,
  catalogs,
  diagnosticText,
  elementSources,
  isJsxKey,
  type Action,
  type ActionDescriptor,
  type ActionPropSchema,
  type BuiltinPropSchema,
  type Command,
  type CommandPropSchema,
  type Catalog,
  type CatalogCommand,
  type CatalogConfig,
  type CatalogDescription,
  type ComponentInfo,
  type CatalogErrorCode,
  type ComponentSchema,
  type DispatchOrigin,
  type InferInput,
  type InferInputShape,
  type InferProp,
  type InferShape,
  type OptionalPropSchema,
  type PropInfo,
  type PropSchema,
  type PropShape,
  type SafeUrlOptions,
  type TreeLimits,
  type ValidatedElementNode,
  type ValidatedTreeNode,
} from "./types.js"

type CommandRule = { kind: "command"; allowed?: ReadonlySet<string> }
type ActionCheck = (
  input: unknown,
  context: ActionContext,
  name: string
) => Data
type ActionRule = { kind: "action"; value?: PropSchema; check?: ActionCheck }
type HandlerRule = CommandRule | ActionRule
type BuiltinRule = { kind: "builtin" } & (
  | { type: "string" | "number" | "boolean" | "safeUrl" }
  | { type: "enum"; allowed: ReadonlySet<string> }
)
type Rule =
  | BuiltinRule
  | { kind: "array"; item: PropSchema }
  | { kind: "custom"; inner: PropSchema; message: string }
  | { kind: "nullable"; inner: PropSchema }
  | { kind: "object"; shape: ReadonlyMap<string, PropSchema> }
  | { kind: "optional"; inner: PropSchema }
  | HandlerRule

type ResolvedLimits = Required<TreeLimits>
type RecordData = Readonly<Record<string, Data>>
type CommandShapes = ReadonlyMap<
  string,
  ReadonlyMap<string, PropSchema> | undefined
>
type Walk = {
  readonly limits: ResolvedLimits
  readonly commands: CommandShapes
  readonly active: Set<object>
  visits: number
  nodes: number
}

type ActionContext = {
  readonly type: string
  readonly props: Component["props"]
  readonly limits: ResolvedLimits
  readonly commands: CommandShapes
}

const rules = new WeakMap<PropSchema, Rule>()
const actionContexts = new WeakMap<ValidatedElementNode, ActionContext>()
const DEFAULT_LIMITS = { maxNodes: 512, maxDepth: 32, maxTextLength: 4096 }
const MAX_TREE_DEPTH = 128
const URL_SCHEME = /^[a-z][a-z0-9+.-]*$/i
const DEFAULT_SCHEMES: ReadonlySet<string> = new Set([
  "http",
  "https",
  "mailto",
  "tel",
])
const NO_SCHEMES: ReadonlySet<string> = new Set()
const empty: Readonly<Record<string, never>> = Object.freeze(
  Object.create(null)
)
const BLOCKED_PROPS = new Set([
  "dangerouslysetinnerhtml",
  "ref",
  "__self",
  "__source",
  "srcdoc",
  "srcset",
  "children",
])
// These attributes can name, target, or activate elements outside the guest tree.
const DOCUMENT_PROPS = new Set(
  `form formaction formmethod formenctype formtarget formnovalidate target
  popovertarget popovertargetaction commandfor command htmlfor for list headers
  usemap itemref id name is slot attributionsrc aria-actions
  aria-activedescendant aria-controls aria-describedby aria-details
  aria-errormessage aria-flowto aria-labelledby aria-owns`.split(/\s+/)
)
const URL_PROPS = new Set([
  "href",
  "src",
  "action",
  "xlinkhref",
  "poster",
  "cite",
  "data",
  "background",
  "longdesc",
  "manifest",
  "ping",
  "codebase",
])
// Inert text on a tag, exempt from the CSS function check.
const TEXT_PROPS = new Set(
  `alt defaultvalue download key label pattern placeholder title
  value`.split(/\s+/)
)
// CSS functions a tag prop may call. No name on this list loads a resource.
const CSS_FUNCTIONS = new Set(
  `rgb rgba hsl hsla hwb lab lch oklab oklch color color-mix light-dark
  calc min max clamp round mod rem sin cos tan asin acos atan atan2 pow sqrt
  hypot log exp abs sign var env matrix matrix3d translate translatex
  translatey translatez translate3d scale scalex scaley scalez scale3d rotate
  rotatex rotatey rotatez rotate3d skew skewx skewy perspective blur
  brightness contrast drop-shadow grayscale hue-rotate invert opacity saturate
  sepia inset circle ellipse polygon path rect xywh linear-gradient
  radial-gradient conic-gradient repeating-linear-gradient
  repeating-radial-gradient repeating-conic-gradient cubic-bezier steps linear
  repeat minmax fit-content is where has not nth-child nth-last-child
  nth-of-type nth-last-of-type`.split(/\s+/)
)
// The code points of a CSS name, so a scanned name is the whole name.
const CSS_NAME = /[-\w\u0000\u0080-\uffff]/
// url() loads nothing only when its argument is a fragment.
const FRAGMENT = /[\t\n\f\r ]*["']?#/y

// Errors whose innermost path segment is a JSX key.
const keyedErrors = new WeakSet<CatalogError>()

// Runs while an error unwinds: prefixes one segment per element, its JSX key
// or else its child index, and records the raw node for the span lookup.
function locate(
  error: unknown,
  siblings: readonly unknown[],
  props?: unknown,
  node?: object
): void {
  if (error instanceof CatalogError && error.span === undefined) {
    const owners = catalogErrorNodes.get(error)
    // Only the segments nearest the failing element are kept.
    if (!(owners && owners.length > 7)) {
      // A failing child was never added, so the length is its index.
      let at =
        keyedErrors.delete(error) || !owners ? "" : `[${siblings.length}] `
      // The raw props are read as data: their snapshot may be what failed.
      const key: unknown = Object.getOwnPropertyDescriptor(
        Object(props),
        "key"
      )?.value
      if (isJsxKey(key)) {
        keyedErrors.add(error)
        const name = String(key)
        at = `key=${quotedName(name, 40)} ${at}`
      }
      error.message = at + error.message
    }
    if (node !== undefined) {
      if (owners === undefined) {
        catalogErrorNodes.set(error, [node])
      } else {
        owners.push(node)
      }
    }
  }
}

function fail(code: CatalogErrorCode, message: string): never {
  throw new CatalogError(code, diagnosticText(message))
}

function quotedName(name: string, limit = 64): string {
  const quoted = diagnosticText(JSON.stringify(name.slice(0, limit)))
  return name.length > limit ? `${quoted}…` : quoted
}

function allowedNames(
  names: Iterable<string>,
  include?: (name: string) => boolean,
  quote = false
): string {
  const listed: string[] = []
  for (const name of names) {
    if (include !== undefined && !include(name)) {
      continue
    }
    if (listed.length === 20) {
      return `${listed.join(", ")}, ...`
    }
    listed.push(quote ? quotedName(name) : name)
  }
  return listed.length === 0 ? "none." : `${listed.join(", ")}.`
}

// Closest first: case-insensitive equality, then a shared prefix, then edit distance.
function closestFirst(wanted: string, names: Iterable<string>): string[] {
  const target = wanted.slice(0, 40).toLowerCase()
  const rank = (name: string): number => {
    const lower = name.slice(0, 40).toLowerCase()
    if (lower === target) {
      return -2
    }
    if (lower.startsWith(target) || target.startsWith(lower)) {
      return -1
    }
    let previous = Array.from({ length: lower.length + 1 }, (_, j) => j)
    for (let i = 1; i <= target.length; i++) {
      const row = [i]
      for (let j = 1; j <= lower.length; j++) {
        row[j] = Math.min(
          row[j - 1]! + 1,
          previous[j]! + 1,
          previous[j - 1]! + Number(target[i - 1] !== lower[j - 1])
        )
      }
      previous = row
    }
    return previous[lower.length]!
  }
  return [...names]
    .map((name) => [rank(name), name] as const)
    .sort((a, b) => a[0] - b[0])
    .map(([, name]) => name)
}

function componentPrefix(component?: string): string {
  return component === undefined ? "" : `<${component}>: `
}

function invalidProp(name: string, detail: string, component?: string): never {
  return fail(
    "INVALID_PROP",
    `${componentPrefix(component)}invalid value for prop ${quotedName(name)}: ${detail}`
  )
}

function recordEntries(
  value: unknown,
  code: CatalogErrorCode = "UNSAFE_TREE",
  maxKeys?: number
): [string, unknown][] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    fail(code, "Expected a plain object.")
  }
  // Engine output is frozen and has only own enumerable data fields.
  const reusable = isReusableData(value)
  if (!reusable) {
    const proto = Object.getPrototypeOf(value)
    if (proto !== null && proto !== Object.prototype) {
      fail(code, "Only plain objects are allowed.")
    }
  }
  const keys = reusable ? Object.keys(value) : Reflect.ownKeys(value)
  if (maxKeys !== undefined && keys.length > maxKeys) {
    fail("NODE_LIMIT", "Object exceeds the catalog node limit.")
  }
  return keys.map((key) => {
    if (typeof key !== "string" || key === "__proto__" || key.includes("\0")) {
      fail(code, "Unsafe object key.")
    }
    return [
      key,
      reusable ? (value as RecordData)[key] : ownValue(value, key, code),
    ]
  })
}

function ownValue(
  object: object,
  key: string,
  code: CatalogErrorCode
): unknown {
  const desc = Object.getOwnPropertyDescriptor(object, key)
  if (!desc?.enumerable || !Object.hasOwn(desc, "value")) {
    fail(code, "Only enumerable own data fields are allowed.")
  }
  return desc.value
}

function arrayItems(value: readonly unknown[], walk: Walk): readonly unknown[] {
  const reusable = isReusableData(value)
  const length: unknown = reusable
    ? value.length
    : Object.getOwnPropertyDescriptor(value, "length")?.value
  if (
    (!reusable && Object.getPrototypeOf(value) !== Array.prototype) ||
    typeof length !== "number"
  ) {
    fail("UNSAFE_TREE", "Expected a plain array.")
  }
  if (length > visitLimit(walk) - walk.visits) {
    fail("NODE_LIMIT", "Array exceeds the catalog node limit.")
  }
  if (reusable) {
    return value
  }
  if (Reflect.ownKeys(value).length !== length + 1) {
    fail("UNSAFE_TREE", "Arrays must be dense and have no extra fields.")
  }
  return Array.from({ length }, (_, i) =>
    ownValue(value, String(i), "UNSAFE_TREE")
  )
}

function visitLimit(walk: Walk): number {
  // Count data and structural wrappers separately from renderable nodes.
  return Math.max(32, walk.limits.maxNodes * 8)
}

function visit(walk: Walk, depth: number): void {
  walk.visits += 1
  if (walk.visits > visitLimit(walk)) {
    fail("NODE_LIMIT", "Tree data exceeds the catalog node limit.")
  }
  if (depth > walk.limits.maxDepth) {
    fail("DEPTH_LIMIT", "Tree exceeds the catalog depth limit.")
  }
}

function descend<T>(walk: Walk, value: object, fn: () => T): T {
  if (walk.active.has(value)) {
    fail("UNSAFE_TREE", "Cyclic tree data is forbidden.")
  }
  walk.active.add(value)
  try {
    return fn()
  } finally {
    walk.active.delete(value)
  }
}

function checkText(value: string, walk: Walk): string {
  if (value.includes("\0")) {
    fail("UNSAFE_TREE", "NUL characters are forbidden.")
  }
  if (value.length > walk.limits.maxTextLength) {
    fail("TEXT_LIMIT", "Text exceeds the catalog text limit.")
  }
  return value
}

function snapshot(value: unknown, walk: Walk, depth: number): Data {
  visit(walk, depth)
  return snapshotVisited(value, walk, depth)
}

function snapshotVisited(value: unknown, walk: Walk, depth: number): Data {
  if (typeof value === "string") {
    return checkText(value, walk)
  }
  if (
    value === null ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  ) {
    return value
  }
  if (typeof value !== "object") {
    fail("UNSAFE_TREE", "Expected plain data with finite numbers.")
  }
  return descend(walk, value, () => {
    if (Array.isArray(value)) {
      return Object.freeze(
        arrayItems(value, walk).map((item) => snapshot(item, walk, depth + 1))
      )
    }
    const data: Record<string, Data> = Object.create(null)
    for (const [key, item] of recordEntries(
      value,
      "UNSAFE_TREE",
      visitLimit(walk) - walk.visits
    )) {
      checkText(key, walk)
      data[key] = snapshot(item, walk, depth + 1)
    }
    return Object.freeze(data)
  })
}

function integerLimit(
  value: number,
  name: string,
  min: number,
  max = Number.MAX_SAFE_INTEGER
): number {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    fail(
      "INVALID_CATALOG_INPUT",
      `${name} must be an integer between ${min} and ${max}.`
    )
  }
  return value
}

function resolveLimits(
  base: ResolvedLimits,
  limits?: TreeLimits
): ResolvedLimits {
  if (limits === undefined) {
    return base
  }
  const values = new Map(recordEntries(limits, "INVALID_CATALOG_INPUT"))
  const setting = (key: keyof TreeLimits): number =>
    (values.get(key) === undefined ? base[key] : values.get(key)) as number
  return {
    maxNodes: integerLimit(
      setting("maxNodes"),
      "maxNodes",
      1,
      Math.floor(Number.MAX_SAFE_INTEGER / 8)
    ),
    maxDepth: integerLimit(setting("maxDepth"), "maxDepth", 1, MAX_TREE_DEPTH),
    maxTextLength: integerLimit(setting("maxTextLength"), "maxTextLength", 0),
  }
}

function newWalk(limits: ResolvedLimits, commands: CommandShapes): Walk {
  return { limits, commands, active: new Set(), visits: 0, nodes: 0 }
}

function requireSchema(schema: unknown): asserts schema is PropSchema {
  if (
    typeof schema !== "function" &&
    (typeof schema !== "object" ||
      schema === null ||
      typeof (schema as { parse?: unknown }).parse !== "function")
  ) {
    fail(
      "INVALID_CATALOG_INPUT",
      "A prop schema needs a validation function or parse method."
    )
  }
}

function copyShape(shape: PropShape | undefined): Map<string, PropSchema> {
  const copied = new Map<string, PropSchema>()
  if (shape !== undefined) {
    for (const [name, schema] of recordEntries(
      shape,
      "INVALID_CATALOG_INPUT"
    )) {
      requireSchema(schema)
      copied.set(name, schema)
    }
  }
  return copied
}

function withRule<T>(rule: Rule): (value: unknown) => T {
  // Catalog-aware rules are always evaluated with the catalog's policy.
  const schema = (): never =>
    fail("INVALID_CATALOG_INPUT", "Use this schema inside a catalog.")
  rules.set(schema, rule)
  return schema
}

function isSafeUrl(
  value: string,
  schemes: ReadonlySet<string>,
  relative: boolean
): boolean {
  const url = value.trim()
  const scheme = /^([^/?#]*):/.exec(url)?.[1]
  return (
    !/[\u0000-\u001f\u007f\\]/.test(value) &&
    !url.startsWith("//") &&
    (scheme === undefined ? relative : schemes.has(scheme.toLowerCase()))
  )
}

function builtin<T>(
  rule: BuiltinRule,
  parse: (value: unknown) => T
): BuiltinPropSchema<T> {
  rules.set(parse, rule)
  return parse as BuiltinPropSchema<T>
}

function safeUrl(options: SafeUrlOptions = {}): BuiltinPropSchema<string> {
  const fields = new Map(recordEntries(options, "INVALID_CATALOG_INPUT"))
  const schemes = fields.get("schemes")
  const relative = fields.get("relative")
  if (relative !== undefined && typeof relative !== "boolean") {
    fail("INVALID_CATALOG_INPUT", "safeUrl relative must be a boolean.")
  }
  let allowed = DEFAULT_SCHEMES
  if (schemes !== undefined) {
    if (!Array.isArray(schemes)) {
      fail("INVALID_CATALOG_INPUT", "safeUrl schemes must be an array.")
    }
    allowed = new Set(
      Array.from({ length: schemes.length }, (_, i) => {
        const scheme = ownValue(schemes, String(i), "INVALID_CATALOG_INPUT")
        if (typeof scheme !== "string" || !URL_SCHEME.test(scheme)) {
          fail(
            "INVALID_CATALOG_INPUT",
            "safeUrl schemes must be valid scheme names."
          )
        }
        return scheme.toLowerCase()
      })
    )
  }
  return builtin({ kind: "builtin", type: "safeUrl" }, (value) => {
    if (typeof value !== "string") {
      fail("INVALID_PROP", "Expected a URL string.")
    }
    if (!isSafeUrl(value, allowed, relative ?? true)) {
      fail("INVALID_PROP", "Unsafe URL.")
    }
    return value
  })
}

// A fixed host message replaces the generic one when the schema rejects a
// value, so the message never carries the rejected value or host state. It
// wraps a value schema: optional goes outside, and handlers keep their own.
function custom<Inner extends PropSchema>(
  inner: Inner,
  message: string
): BuiltinPropSchema<InferProp<Inner>, InferInput<Inner>> {
  requireSchema(inner)
  if (
    rules.get(inner)?.kind === "optional" ||
    handlerRule(inner) !== undefined
  ) {
    fail(
      "INVALID_CATALOG_INPUT",
      "prop.custom cannot wrap an optional, action or command schema."
    )
  }
  if (
    typeof message !== "string" ||
    message.length === 0 ||
    message.length > 200
  ) {
    fail(
      "INVALID_CATALOG_INPUT",
      "A custom prop message must have 1 to 200 characters."
    )
  }
  return withRule({ kind: "custom", inner, message }) as BuiltinPropSchema<
    InferProp<Inner>,
    InferInput<Inner>
  >
}

function optional<Inner extends PropSchema>(
  inner: Inner
): OptionalPropSchema<InferProp<Inner>, Inner>
function optional<T>(inner: PropSchema<T>): OptionalPropSchema<T>
function optional(inner: PropSchema): OptionalPropSchema<unknown> {
  requireSchema(inner)
  return withRule({ kind: "optional", inner }) as OptionalPropSchema<unknown>
}

function nullable<Inner extends PropSchema>(
  inner: Inner
): BuiltinPropSchema<InferProp<Inner> | null, InferInput<Inner> | null> {
  requireSchema(inner)
  if (handlerRule(inner) !== undefined) {
    fail(
      "INVALID_CATALOG_INPUT",
      "prop.nullable cannot wrap an action or command schema."
    )
  }
  return withRule({ kind: "nullable", inner }) as BuiltinPropSchema<
    InferProp<Inner> | null,
    InferInput<Inner> | null
  >
}

function array<Item extends PropSchema>(
  item: Item
): BuiltinPropSchema<readonly InferProp<Item>[], readonly InferInput<Item>[]>
function array<T>(
  item: PropSchema<T>
): BuiltinPropSchema<readonly T[], readonly Data[]>
function array(
  item: PropSchema
): BuiltinPropSchema<readonly unknown[], readonly Data[]> {
  requireSchema(item)
  return withRule({ kind: "array", item }) as BuiltinPropSchema<
    readonly unknown[],
    readonly Data[]
  >
}

function action(): ActionPropSchema<undefined>
function action<Value extends PropSchema | undefined>(
  value: Value
): ActionPropSchema<Value>
function action(value?: PropSchema): ActionPropSchema<PropSchema | undefined> {
  return withRule({
    kind: "action",
    value,
    check: value === undefined ? undefined : compileActionCheck(value),
  }) as ActionPropSchema<PropSchema | undefined>
}

const prop = Object.freeze({
  string: () =>
    builtin({ kind: "builtin", type: "string" }, (value) => {
      if (typeof value !== "string") {
        fail("INVALID_PROP", "Expected a string.")
      }
      return value
    }),
  number: () =>
    builtin({ kind: "builtin", type: "number" }, (value) => {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        fail(
          "INVALID_PROP",
          `Expected a finite number.${typeof value === "string" ? ' Write {10}, not "10".' : ""}`
        )
      }
      return value
    }),
  boolean: () =>
    builtin({ kind: "builtin", type: "boolean" }, (value) => {
      if (typeof value !== "boolean") {
        fail(
          "INVALID_PROP",
          `Expected a boolean.${typeof value === "string" ? ' Write {true}, not "true".' : ""}`
        )
      }
      return value
    }),
  enum: <const T extends readonly string[]>(
    values: T
  ): BuiltinPropSchema<T[number]> => {
    const allowed = new Set(values)
    for (const value of allowed) {
      if (typeof value !== "string") {
        fail("INVALID_CATALOG_INPUT", "Enum values must be strings.")
      }
    }
    return builtin({ kind: "builtin", type: "enum", allowed }, (value) => {
      if (!allowed.has(value as T[number])) {
        fail(
          "INVALID_PROP",
          `Expected one of ${allowedNames(allowed, undefined, true)}`
        )
      }
      return value as T[number]
    })
  },
  safeUrl,
  custom,
  array,
  object: <const Shape extends PropShape>(
    shape: Shape
  ): BuiltinPropSchema<InferShape<Shape>, InferInputShape<Shape>> =>
    withRule({ kind: "object", shape: copyShape(shape) }) as BuiltinPropSchema<
      InferShape<Shape>,
      InferInputShape<Shape>
    >,
  optional,
  nullable,
  action,
  command: <const Allowed extends readonly string[] | undefined = undefined>(
    allowed?: Allowed
  ): CommandPropSchema<Allowed> => {
    const names = allowed === undefined ? undefined : new Set(allowed)
    for (const name of names ?? []) {
      if (typeof name !== "string") {
        fail(
          "INVALID_CATALOG_INPUT",
          "Command allowlist entries must be strings."
        )
      }
    }
    return withRule({
      kind: "command",
      allowed: names,
    }) as CommandPropSchema<Allowed>
  },
})

function describeProp(
  schema: PropSchema,
  commands: CommandShapes,
  cache: Map<PropSchema, PropInfo>
): PropInfo {
  const cached = cache.get(schema)
  if (cached !== undefined) {
    return cached
  }
  let rule = rules.get(schema)
  // Only an outer optional wrapper allows an omitted prop.
  const optional = rule?.kind === "optional"
  let nullable = false
  while (
    rule?.kind === "optional" ||
    rule?.kind === "nullable" ||
    rule?.kind === "custom"
  ) {
    nullable ||= rule.kind === "nullable"
    rule = rules.get(rule.inner)
  }
  const info: PropInfo =
    rule?.kind === "builtin"
      ? rule.type === "enum"
        ? {
            kind: "enum",
            values: Object.freeze([...rule.allowed]),
            optional,
            nullable,
          }
        : { kind: rule.type, optional, nullable }
      : rule?.kind === "array"
        ? {
            kind: "array",
            item: describeProp(rule.item, commands, cache),
            optional,
            nullable,
          }
        : rule?.kind === "object"
          ? {
              kind: "object",
              fields: describeShape(rule.shape, commands, cache),
              optional,
              nullable,
            }
          : rule?.kind === "action"
            ? {
                kind: "action",
                ...(rule.value && {
                  value: describeProp(rule.value, commands, cache),
                }),
                optional,
                nullable,
              }
            : rule?.kind === "command"
              ? {
                  kind: "command",
                  commands: Object.freeze([
                    ...(rule.allowed ?? commands.keys()),
                  ]),
                  optional,
                  nullable,
                }
              : { kind: "custom", optional, nullable }
  const frozen = Object.freeze(
    Object.assign(Object.create(null) as object, info)
  )
  cache.set(schema, frozen)
  return frozen
}

function describeShape(
  shape: ReadonlyMap<string, PropSchema>,
  commands: CommandShapes,
  cache: Map<PropSchema, PropInfo>
): Readonly<Record<string, PropInfo>> {
  const info: Record<string, PropInfo> = Object.create(null)
  for (const [key, schema] of shape) {
    info[key] = describeProp(schema, commands, cache)
  }
  return Object.freeze(info)
}

function checkAllowlists(
  schema: PropSchema,
  commands: CommandShapes,
  visited: Set<PropSchema>
): void {
  if (visited.has(schema)) {
    return
  }
  visited.add(schema)
  const rule = rules.get(schema)
  if (rule?.kind === "command") {
    for (const name of rule.allowed ?? []) {
      if (!commands.has(name)) {
        fail(
          "INVALID_CATALOG_INPUT",
          `Unregistered command in allowlist: ${quotedName(name)}.`
        )
      }
    }
  } else if (rule?.kind === "object") {
    for (const inner of rule.shape.values()) {
      checkAllowlists(inner, commands, visited)
    }
  } else if (rule?.kind === "action") {
    if (rule.value) {
      checkAllowlists(rule.value, commands, visited)
    }
  } else if (rule && "inner" in rule) {
    checkAllowlists(rule.inner, commands, visited)
  } else if (rule?.kind === "array") {
    checkAllowlists(rule.item, commands, visited)
  }
}

function unwrap(schema: PropSchema | undefined): Rule | undefined {
  let rule = schema === undefined ? undefined : rules.get(schema)
  while (
    rule?.kind === "optional" ||
    rule?.kind === "nullable" ||
    rule?.kind === "custom"
  ) {
    rule = rules.get(rule.inner)
  }
  return rule
}

function handlerRule(schema: PropSchema | undefined): HandlerRule | undefined {
  const rule = unwrap(schema)
  return rule?.kind === "command" || rule?.kind === "action" ? rule : undefined
}

function applySchema(
  schema: PropSchema,
  value: Data,
  name: string,
  walk: Walk,
  depth: number,
  component?: string
): Data {
  const rule = rules.get(schema)
  switch (rule?.kind) {
    case "array":
      if (!Array.isArray(value)) {
        invalidProp(name, "Expected an array.", component)
      }
      return Object.freeze(
        value.map((item) =>
          applySchema(rule.item, item, name, walk, depth + 1, component)
        )
      )
    case "object":
      return validateShape(rule.shape, value, walk, depth + 1)
    case "custom":
      try {
        return applySchema(rule.inner, value, name, walk, depth, component)
      } catch (error) {
        if (error instanceof CatalogError && error.code === "INVALID_PROP") {
          invalidProp(name, rule.message, component)
        }
        throw error
      }
    case "optional":
      return applySchema(rule.inner, value, name, walk, depth, component)
    case "nullable":
      return value === null
        ? null
        : applySchema(rule.inner, value, name, walk, depth, component)
    case "command":
      return checkCommand(value, rule, walk, depth, name, component)
    case "action":
      visit(walk, depth + 1)
      return checkDescriptor(value, "action", name, component)
    default: {
      let output: unknown
      try {
        output =
          typeof schema === "function" ? schema(value) : schema.parse(value)
      } catch (error) {
        const detail =
          rule?.kind === "builtin" && error instanceof CatalogError
            ? error.message
            : "The schema rejected the value."
        invalidProp(name, detail, component)
      }
      return output === value ? value : snapshot(output, walk, depth)
    }
  }
}

// Names the admitted spelling of a prop written with other case, hyphens or a
// namespace colon, and says to drop a namespace declaration from a tag.
function unknownPropHint(
  name: string,
  allowed: Iterable<string>,
  include: (name: string) => boolean,
  tag: boolean
): string {
  const plain = (key: string) => key.toLowerCase().replace(/[-:]/g, "")
  const wanted = plain(name)
  for (const key of allowed) {
    if (plain(key) === wanted && include(key)) {
      return ` Write ${quotedName(key)}.`
    }
  }
  return tag && /^xmlns(?::|$)/i.test(name)
    ? " Omit it: the tag's namespace is implicit."
    : ""
}

function isForbiddenProp(name: string, schema?: PropSchema): boolean {
  const lower = name.toLowerCase()
  return (
    BLOCKED_PROPS.has(lower) ||
    (lower.startsWith("on") && handlerRule(schema) === undefined)
  )
}

function validateShape(
  shape: ReadonlyMap<string, PropSchema>,
  value: Data,
  walk: Walk,
  depth: number,
  component?: string
): RecordData {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    fail("INVALID_PROP", "Expected an object for props or a command payload.")
  }
  const input = value as RecordData
  const output: Record<string, Data> = Object.create(null)
  for (const [name, raw] of Object.entries(input)) {
    const schema = shape.get(name)
    if (component !== undefined) {
      if (isForbiddenProp(name, schema)) {
        fail(
          "INVALID_PROP",
          `<${component}>: prop ${quotedName(name)} is forbidden.${
            BLOCKED_PROPS.has(name.toLowerCase())
              ? ""
              : " Use an interactive catalog component instead."
          }`
        )
      }
      if (name === "key" && schema === undefined) {
        output.key = raw
        continue
      }
    }
    if (schema === undefined) {
      // A tag also refuses document-reference props after validation.
      const tag = component !== undefined && /^[a-z]/.test(component)
      const include = (key: string) =>
        component === undefined ||
        (!isForbiddenProp(key, shape.get(key)) &&
          !(tag && DOCUMENT_PROPS.has(key.toLowerCase().replace(":", ""))))
      fail(
        "INVALID_PROP",
        `${componentPrefix(component)}unknown prop ${quotedName(name)}.${unknownPropHint(name, shape.keys(), include, tag)} Allowed props: ${allowedNames(shape.keys(), include)}`
      )
    }
    output[name] = applySchema(schema, raw, name, walk, depth, component)
  }
  for (const [name, schema] of shape) {
    if (!Object.hasOwn(input, name) && rules.get(schema)?.kind !== "optional") {
      fail(
        "INVALID_PROP",
        `${componentPrefix(component)}missing required prop ${quotedName(name)}.`
      )
    }
  }
  return Object.freeze(output)
}

function checkDescriptor(
  value: Data,
  kind: HandlerRule["kind"],
  name: string,
  component?: string
): ActionDescriptor & RecordData {
  const label = kind === "action" ? "An action" : "A command"
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    invalidProp(name, `${label} is an object like { type: "save" }.`, component)
  }
  const { type } = value as RecordData
  if (typeof type !== "string" || (kind === "action" && type.length === 0)) {
    invalidProp(name, `${label} needs a string type.`, component)
  }
  const extra = Object.keys(value).find(
    (key) => key !== "type" && key !== "payload"
  )
  if (extra !== undefined) {
    invalidProp(
      name,
      `${label} has only type and payload. Move extra fields such as ${quotedName(extra)} into payload.`,
      component
    )
  }
  return value as ActionDescriptor & RecordData
}

function checkCommand(
  value: Data,
  rule: CommandRule,
  walk: Walk,
  depth: number,
  name: string,
  component?: string
): Command {
  visit(walk, depth + 1)
  const { type, payload } = checkDescriptor(value, "command", name, component)
  if (!walk.commands.has(type) || (rule.allowed && !rule.allowed.has(type))) {
    const allowed = allowedNames(
      rule.allowed ?? walk.commands.keys(),
      (key) => walk.commands.has(key),
      true
    )
    fail(
      "UNKNOWN_COMMAND",
      `${componentPrefix(component)}unknown or disallowed command ${quotedName(type)}. Allowed commands: ${allowed}`
    )
  }
  const shape = walk.commands.get(type)
  if (shape !== undefined) {
    return Object.freeze({
      type,
      payload: validateShape(
        shape,
        payload === undefined ? empty : payload,
        walk,
        depth + 1
      ),
    })
  }
  if (payload !== undefined) {
    invalidProp(
      name,
      `Command ${quotedName(type)} does not accept a payload.`,
      component
    )
  }
  return Object.freeze({ type })
}

function compileActionCheck(schema: PropSchema): ActionCheck {
  requireSchema(schema)
  return (input, context, name) => {
    try {
      const walk = newWalk(context.limits, context.commands)
      return applySchema(schema, snapshot(input, walk, 1), name, walk, 1)
    } catch (error) {
      fail(
        "INVALID_ACTION_INPUT",
        `<${context.type}>: invalid action input for prop ${quotedName(name)}: ${error instanceof CatalogError ? error.message : "The schema rejected the value."}`
      )
    }
  }
}

function resolveAction(
  node: ValidatedElementNode,
  name: string,
  errorCode: "UNSAFE_TREE" | "INVALID_ACTION_INPUT"
): ActionDescriptor | ((input: unknown) => Action) {
  const context = actionContexts.get(node)
  const descriptor = context === undefined ? undefined : node.actions?.[name]
  const rule = handlerRule(context?.props.get(name))
  if (
    context === undefined ||
    descriptor === undefined ||
    rule?.kind !== "action"
  ) {
    fail(
      errorCode,
      `Action prop ${JSON.stringify(name)} was not admitted on this node.`
    )
  }
  const { check } = rule
  return check === undefined
    ? descriptor
    : (input) => ({ ...descriptor, value: check(input, context, name) })
}

function actionFor(
  node: ValidatedElementNode,
  name: string,
  value?: unknown
): Action {
  const complete = resolveAction(node, name, "INVALID_ACTION_INPUT")
  if (typeof complete === "function") {
    return complete(value)
  }
  if (value !== undefined) {
    fail(
      "INVALID_ACTION_INPUT",
      `<${node.type}>: action prop ${JSON.stringify(name)} does not accept a value.`
    )
  }
  return complete
}

function bindAction<C extends CatalogConfig>(
  node: ValidatedElementNode<C>,
  name: string,
  onAction:
    ((action: Action, origin: DispatchOrigin<C>) => unknown) | undefined,
  onError: ((error: unknown) => void) | undefined
): (input: unknown) => boolean {
  const complete = resolveAction(node, name, "UNSAFE_TREE")
  if (typeof complete !== "function") {
    return () =>
      onAction != null && onAction(complete, { node, prop: name }) !== false
  }
  return (input) => {
    let action: Action
    try {
      action = complete(input)
    } catch (error) {
      if (onError === undefined) {
        throw error
      }
      onError(error)
      return false
    }
    return onAction != null && onAction(action, { node, prop: name }) !== false
  }
}

function checkReactProps(
  component: string,
  props: RecordData,
  documentProps: ReadonlySet<string>
): void {
  if (props.key !== undefined && !isJsxKey(props.key)) {
    invalidProp(
      "key",
      "The JSX key must be a string or finite number.",
      component
    )
  }
  if (/^[a-z]/.test(component)) {
    checkTagProps(component, component, props, documentProps)
  }
}

// The floor for props that reach a DOM tag: validation applies it to
// lowercase names, and the renderer to every tag registry entry.
function checkTagProps(
  tag: string,
  component: string,
  props: RecordData,
  documentProps?: ReadonlySet<string>
): void {
  // Only a link may name another origin; other URL props load without a click.
  const link = /^(?:a|area)$/i.test(tag)
  for (const [name, value] of Object.entries(props)) {
    const lower = name.toLowerCase().replace(":", "")
    if (
      (DOCUMENT_PROPS.has(lower) && !documentProps?.has(name)) ||
      (link &&
        lower === "rel" &&
        typeof value === "string" &&
        /(?:^|[\t\n\f\r ])opener(?:$|[\t\n\f\r ])/i.test(value))
    ) {
      invalidProp(
        name,
        "A tag cannot grant access to the host document.",
        component
      )
    }
    if (lower === "attributename") {
      // An animation that targets an attribute can rewrite its checked value.
      const target =
        typeof value === "string" &&
        /^(?:[A-Za-z_][\w.-]*:)?[A-Za-z_][\w.-]*$/.test(value)
          ? value.slice(value.lastIndexOf(":") + 1).toLowerCase()
          : undefined
      if (
        target === undefined ||
        URL_PROPS.has(target) ||
        BLOCKED_PROPS.has(target) ||
        DOCUMENT_PROPS.has(target) ||
        target === "rel" ||
        target.startsWith("on") ||
        target === "style"
      ) {
        invalidProp(
          name,
          "An animation names a plain attribute and cannot target a URL, handler or style attribute.",
          component
        )
      }
    }
    if (
      lower === "style" &&
      (typeof value !== "object" || value === null || Array.isArray(value))
    ) {
      invalidProp(name, "An intrinsic style prop must be an object.", component)
    }
    if (URL_PROPS.has(lower)) {
      if (typeof value !== "string") {
        invalidProp(name, "Expected a URL string.", component)
      }
      if (link && (lower === "href" || lower === "xlinkhref")) {
        if (!isSafeUrl(value, DEFAULT_SCHEMES, true)) {
          invalidProp(name, "Unsafe URL.", component)
        }
      } else {
        const urls = lower === "ping" ? value.split(/ +/) : [value]
        for (const url of urls) {
          if (!isSafeUrl(url, NO_SCHEMES, true)) {
            invalidProp(
              name,
              "Expected a relative URL. Only the href of a link can name another site.",
              component
            )
          }
        }
      }
    } else if (
      typeof value === "string" &&
      !TEXT_PROPS.has(lower) &&
      !lower.startsWith("aria-") &&
      !lower.startsWith("data-")
    ) {
      const detail = cssCallError(value)
      if (detail !== undefined) {
        invalidProp(name, detail, component)
      }
    }
  }
}

// Fail-closed: a call is refused unless its name is on the allowlist. A CSS
// escape can spell any name, so a backslash is refused before the scan.
function cssCallError(value: string): string | undefined {
  if (value.includes("\\")) {
    return "A tag prop cannot hold a backslash."
  }
  // Linear: the name runs before two ( never overlap.
  let end = value.indexOf("(")
  while (end !== -1) {
    let start = end
    while (start > 0 && CSS_NAME.test(value[start - 1]!)) {
      start -= 1
    }
    const name = value.slice(start, end).toLowerCase()
    FRAGMENT.lastIndex = end + 1
    if (
      name === "url"
        ? !FRAGMENT.test(value)
        : name !== "" && !CSS_FUNCTIONS.has(name)
    ) {
      return `A tag prop can call only common CSS functions, such as rgb(), calc() and rotate(), and url() only with #id, not ${name.slice(0, 32)}().`
    }
    end = value.indexOf("(", end + 1)
  }
  return undefined
}

function walkChildren(
  raw: unknown,
  walk: Walk,
  depth: number,
  onChild: (value: unknown, depth: number) => void
): void {
  visit(walk, depth)
  if (Array.isArray(raw)) {
    descend(walk, raw, () => {
      for (const child of arrayItems(raw, walk)) {
        walkChildren(child, walk, depth + 1, onChild)
      }
    })
  } else if (raw !== null && raw !== undefined && typeof raw !== "boolean") {
    onChild(
      typeof raw === "number" && Number.isFinite(raw) ? String(raw) : raw,
      depth
    )
  }
}

type ChildPolicy = {
  readonly allowed?: ReadonlySet<string>
  readonly max: number
}
type Component = {
  readonly documentProps: ReadonlySet<string>
  readonly unlisted: boolean
  readonly props: ReadonlyMap<string, PropSchema>
  readonly children: ChildPolicy
  readonly within?: readonly string[]
}

function withinPolicy(value: unknown): readonly string[] | undefined {
  if (value === undefined) {
    return undefined
  }
  if (!Array.isArray(value)) {
    fail("INVALID_CATALOG_INPUT", "within must be an array of component names.")
  }
  return Array.from({ length: value.length }, (_, i) => {
    const name = ownValue(value, String(i), "INVALID_CATALOG_INPUT")
    if (typeof name !== "string") {
      fail(
        "INVALID_CATALOG_INPUT",
        "within must be an array of component names."
      )
    }
    return name
  })
}

function childPolicy(config: ComponentSchema["children"]): ChildPolicy {
  if (config === undefined || config === false) {
    return { max: 0 }
  }
  if (config === true) {
    return { max: Infinity }
  }
  const fields = new Map(recordEntries(config, "INVALID_CATALOG_INPUT"))
  const max = fields.get("max") as number | undefined
  const allowed = fields.get("allowed")
  if (
    allowed !== undefined &&
    (!Array.isArray(allowed) ||
      !Array.from(allowed).every((item) => typeof item === "string"))
  ) {
    fail(
      "INVALID_CATALOG_INPUT",
      "children.allowed must be an array of component names."
    )
  }
  return {
    max: max === undefined ? Infinity : integerLimit(max, "children.max", 0),
    allowed:
      allowed === undefined ? undefined : new Set(allowed as readonly string[]),
  }
}

// The children have passed structural checks and have no accessors.
function checkChildren(
  children: readonly unknown[],
  policy: ChildPolicy,
  component: string
): void {
  let count = 0
  const check = (nodes: readonly unknown[]): void => {
    for (const child of nodes) {
      if (child === null || child === undefined || typeof child === "boolean") {
        continue
      }
      if (Array.isArray(child)) {
        check(child)
        continue
      }
      const node =
        typeof child === "object"
          ? (child as Record<string, unknown>)
          : undefined
      const type = node && Object.hasOwn(node, "type") ? node.type : undefined
      if (
        type === null &&
        node &&
        Object.hasOwn(node, "children") &&
        Array.isArray(node.children)
      ) {
        check(node.children)
        continue
      }
      count += 1
      if (policy.max === 0) {
        fail("INVALID_PROP", `<${component}>: does not accept children.`)
      }
      if (count > policy.max) {
        fail(
          "INVALID_PROP",
          `<${component}>: accepts at most ${policy.max} ${policy.max === 1 ? "child" : "children"}.`
        )
      }
      if (
        policy.allowed &&
        (typeof type !== "string" || !policy.allowed.has(type))
      ) {
        const label = typeof type === "string" ? quotedName(type) : "text"
        fail(
          "INVALID_PROP",
          `<${component}>: child ${label} is not allowed. Allowed children: ${allowedNames(policy.allowed)}`
        )
      }
    }
  }
  check(children)
}

function checkComponentProps(
  type: string,
  component: Component,
  props: Data,
  walk: Walk,
  depth: number
): RecordData {
  const checked = validateShape(component.props, props, walk, depth, type)
  checkReactProps(type, checked, component.documentProps)
  return checked
}

function defineCatalog<const C extends CatalogConfig = CatalogConfig>(
  config: C &
    Record<
      Exclude<C extends unknown ? keyof C : never, keyof CatalogConfig>,
      never
    >
): Catalog<C> {
  const options = new Map(recordEntries(config, "INVALID_CATALOG_INPUT"))
  for (const key of options.keys()) {
    if (
      key !== "module" &&
      key !== "components" &&
      key !== "commands" &&
      key !== "limits"
    ) {
      fail(
        "INVALID_CATALOG_INPUT",
        `Unknown catalog option ${JSON.stringify(key)}.`
      )
    }
  }
  const module = options.get("module") ?? "@ui"
  if (
    typeof module !== "string" ||
    !module ||
    module === "__proto__" ||
    module.includes("\0")
  ) {
    fail("INVALID_CATALOG_INPUT", "Invalid catalog module name.")
  }
  const moduleName: string = module
  const baseLimits = resolveLimits(
    DEFAULT_LIMITS,
    options.get("limits") as TreeLimits | undefined
  )
  const components = new Map<string, Component>()
  const commands = new Map<
    string,
    ReadonlyMap<string, PropSchema> | undefined
  >()
  const descriptions = new Map<string, string>()
  const imports: Record<string, string> = Object.create(null)
  let trackAncestors = false
  for (const [name, raw] of recordEntries(
    options.get("components"),
    "INVALID_CATALOG_INPUT"
  )) {
    if (!/^(?:[A-Z][\w$]*|[a-z][\w$-]*)$/.test(name)) {
      fail("INVALID_CATALOG_INPUT", `Invalid JSX component name "${name}".`)
    }
    const fields = new Map(recordEntries(raw, "INVALID_CATALOG_INPUT"))
    const within = withinPolicy(fields.get("within"))
    trackAncestors ||= within !== undefined
    const declaredDocumentProps = fields.get("documentProps")
    const documentProps =
      declaredDocumentProps === undefined ? [] : declaredDocumentProps
    if (
      !Array.isArray(documentProps) ||
      Array.from(documentProps).some(
        (name) => name !== "id" && name !== "htmlFor"
      )
    ) {
      fail(
        "INVALID_CATALOG_INPUT",
        "Document props must name only id or htmlFor."
      )
    }
    const unlisted = fields.get("unlisted")
    if (unlisted !== undefined && typeof unlisted !== "boolean") {
      fail("INVALID_CATALOG_INPUT", "unlisted must be a boolean.")
    }
    const component: Component = {
      documentProps: new Set(documentProps),
      unlisted: unlisted === true,
      props: copyShape(fields.get("props") as ComponentSchema["props"]),
      children: childPolicy(
        fields.get("children") as ComponentSchema["children"]
      ),
      within,
    }
    components.set(name, component)
    imports[name] = name
  }
  for (const [name, spec] of recordEntries(
    options.get("commands") ?? {},
    "INVALID_CATALOG_INPUT"
  )) {
    if (!name) {
      fail("INVALID_CATALOG_INPUT", "Command types must be nonempty strings.")
    }
    const fields = new Map(recordEntries(spec, "INVALID_CATALOG_INPUT"))
    const description = fields.get("description")
    if (description !== undefined) {
      if (typeof description !== "string") {
        fail("INVALID_CATALOG_INPUT", "Command description must be a string.")
      }
      descriptions.set(name, description)
    }
    const payload = fields.get("payload") as PropShape | undefined
    commands.set(name, payload === undefined ? undefined : copyShape(payload))
  }
  const visited = new Set<PropSchema>()
  for (const shape of [...components.values()]
    .map((component) => component.props)
    .concat([...commands.values()].filter((shape) => shape !== undefined))) {
    for (const schema of shape.values()) {
      checkAllowlists(schema, commands, visited)
    }
  }
  let schemaInfo: Map<PropSchema, PropInfo> | undefined
  let propInfo: Map<string, Readonly<Record<string, PropInfo>>> | undefined
  function propsOf(
    name: string
  ): Readonly<Record<string, PropInfo>> | undefined {
    const component = components.get(name)
    if (component === undefined) {
      return undefined
    }
    const cache = (propInfo ??= new Map())
    const cached = cache.get(name)
    if (cached !== undefined) {
      return cached
    }
    const info: Record<string, PropInfo> = Object.create(null)
    for (const [key, schema] of component.props) {
      info[key] = describeProp(schema, commands, (schemaInfo ??= new Map()))
    }
    cache.set(name, Object.freeze(info))
    return info
  }

  function componentOf(name: string): ComponentInfo | undefined {
    const component = components.get(name)
    if (!component) {
      return undefined
    }
    const { children, within } = component
    return {
      props: propsOf(name)!,
      ...(within && { within: [...within] }),
      children: {
        ...(Number.isFinite(children.max) && { max: children.max }),
        ...(children.allowed && { allowed: [...children.allowed] }),
      },
    }
  }

  let description: CatalogDescription | undefined
  function describe(): CatalogDescription {
    if (description) {
      return description
    }
    const listed: Record<string, ComponentInfo> = Object.create(null)
    const bindings = new Map<string, string[]>()
    for (const [name, component] of components) {
      if (component.unlisted) {
        continue
      }
      const info = componentOf(name)!
      listed[name] = Object.freeze({
        props: info.props,
        ...(info.within && { within: Object.freeze(info.within) }),
        children: Object.freeze({
          ...info.children,
          ...(info.children.allowed && {
            allowed: Object.freeze(info.children.allowed),
          }),
        }),
      })
      for (const [key, schema] of component.props) {
        const rule = handlerRule(schema)
        if (rule?.kind === "command") {
          for (const command of rule.allowed ?? commands.keys()) {
            const sites = bindings.get(command) ?? []
            sites.push(`${name}.${key}`)
            bindings.set(command, sites)
          }
        }
      }
    }
    const commandInfo: Record<string, CatalogDescription["commands"][string]> =
      Object.create(null)
    for (const [name, payload] of commands) {
      commandInfo[name] = Object.freeze({
        ...(descriptions.has(name) && { description: descriptions.get(name)! }),
        ...(payload !== undefined && {
          payload: describeShape(payload, commands, (schemaInfo ??= new Map())),
        }),
        props: Object.freeze(bindings.get(name) ?? []),
      })
    }
    description = Object.freeze({
      module: moduleName,
      components: Object.freeze(listed),
      commands: Object.freeze(commandInfo),
    })
    return description
  }

  function validateTree(
    raw: unknown,
    overrides?: TreeLimits
  ): ValidatedTreeNode<C> {
    const walk = newWalk(resolveLimits(baseLimits, overrides), commands)
    const ancestors = trackAncestors ? new Set<string>() : undefined

    type Node = ValidatedElementNode<C>
    type Child = Node["children"][number]

    function flatten(value: unknown, out: Child[], depth: number): void {
      walkChildren(value, walk, depth, (child, childDepth) => {
        walk.nodes += 1
        if (walk.nodes > walk.limits.maxNodes) {
          fail("NODE_LIMIT", "Tree exceeds the catalog node limit.")
        }
        if (typeof child === "string") {
          out.push(checkText(child, walk))
        } else if (child !== null && typeof child === "object") {
          out.push(descend(walk, child, () => element(child, childDepth)))
        } else {
          fail("UNSAFE_TREE", "Invalid tree node.")
        }
      })
    }

    function admitted(node: Node, value: object): Node {
      elementSources.set(node, value)
      return Object.freeze(node)
    }

    function element(value: object, depth: number): Node {
      const descendants: Child[] = []
      let rawProps: unknown
      try {
        const fields = new Map(recordEntries(value))
        const type = fields.get("type")
        const rawChildren = fields.get("children")
        if (
          fields.size !== 3 ||
          !fields.has("props") ||
          !Array.isArray(rawChildren) ||
          (type !== null && typeof type !== "string")
        ) {
          fail(
            "UNSAFE_TREE",
            "Expected a descriptor with type, props and children."
          )
        }
        rawProps = fields.get("props")
        const props = snapshot(rawProps, walk, depth)
        if (type === null) {
          if (
            typeof props !== "object" ||
            props === null ||
            Array.isArray(props) ||
            Object.keys(props).length !== 0
          ) {
            fail("INVALID_PROP", "Fragments cannot have props.")
          }
          flatten(rawChildren, descendants, depth)
          return admitted(
            {
              type,
              props: empty,
              commands: empty,
              children: Object.freeze(descendants),
            },
            value
          )
        }
        checkText(type, walk)
        const component = components.get(type)
        if (component === undefined) {
          fail(
            "UNKNOWN_COMPONENT",
            `Unknown component ${quotedName(type)}. Allowed components: ${allowedNames(closestFirst(type, components.keys()))}`
          )
        }
        if (
          component.within !== undefined &&
          !component.within.some((name) => ancestors?.has(name))
        ) {
          fail(
            "MISPLACED_COMPONENT",
            `<${type}> must be inside one of these components: ${allowedNames(component.within)}`
          )
        }
        const checked = checkComponentProps(type, component, props, walk, depth)
        const componentProps: Record<string, Data> = Object.create(null)
        const commandProps: Record<string, CatalogCommand<C>> = Object.create(
          null
        )
        let actionProps: Record<string, ActionDescriptor> | undefined
        for (const [name, value] of Object.entries(checked)) {
          switch (handlerRule(component.props.get(name))?.kind) {
            case "command":
              commandProps[name] = value as CatalogCommand<C>
              break
            case "action":
              actionProps ??= Object.create(null) as Record<
                string,
                ActionDescriptor
              >
              actionProps[name] = value as ActionDescriptor
              break
            default:
              componentProps[name] = value
          }
        }
        const addedAncestor = ancestors?.has(type) === false
        if (addedAncestor) {
          ancestors.add(type)
        }
        flatten(rawChildren, descendants, depth)
        if (addedAncestor) {
          ancestors.delete(type)
        }
        checkChildren(descendants, component.children, type)
        const node: Omit<Node, "actions"> & { actions?: Node["actions"] } = {
          type,
          props: Object.freeze(componentProps),
          commands: Object.freeze(commandProps),
          children: Object.freeze(descendants),
        }
        if (actionProps !== undefined) {
          node.actions = Object.freeze(actionProps)
          actionContexts.set(node, {
            type,
            props: component.props,
            limits: walk.limits,
            commands,
          })
        }
        return admitted(node, value)
      } catch (error) {
        locate(error, descendants, rawProps, value)
        throw error
      }
    }

    const children: Child[] = []
    try {
      flatten(raw, children, 1)
    } catch (error) {
      if (Array.isArray(raw)) {
        locate(error, children)
      }
      throw error
    }
    if (children.length < 2) {
      return children[0] ?? null
    }
    return Object.freeze({
      type: null,
      props: empty,
      commands: empty,
      children: Object.freeze(children),
    })
  }

  const catalog = Object.freeze({
    module,
    imports: Object.freeze(imports),
    componentOf,
    describe,
    propsOf,
    validateTree,
  })
  catalogs.add(catalog)
  return catalog
}

export { actionFor, bindAction, checkTagProps, defineCatalog, prop }
