import type { Data } from "@ts0/core"
import { validateAttrs, validateTag } from "./safety.js"
import type { GuestTag } from "./safety.js"

type GuestRecord = Record<string, Data>
type Kind = "string" | "number" | "boolean" | "list"
type Schema = Record<string, Kind | "callback">

type GuestKey = (typeof keys)[number]

type Slot = {
  tag: GuestTag
  role?: string
  props: Record<string, Kind>
  keys: GuestKey[]
  attrs: boolean
  present: boolean
  press: boolean
  keydown: boolean
  navigate: boolean
}

type Metadata = {
  name: string
  options: Schema
  controlled: string[]
  slots: Record<string, Slot>
  actions: string[]
  hasItems: boolean
  hasShown: boolean
}

const nativeKeys = new Set(["ts0RovingStop", "ts0ActiveCell", "reorderDraft"])
const reservedProps = new Set([
  ...Object.getOwnPropertyNames(Object.prototype),
  "action",
  "agent",
  "as",
  "asChild",
  "children",
  "className",
  "controller",
  "dangerouslySetInnerHTML",
  "debug",
  "form",
  "formAction",
  "href",
  "id",
  "innerHTML",
  "internal",
  "key",
  "outerHTML",
  "ref",
  "render",
  "role",
  "src",
  "srcDoc",
  "style",
  "suppressContentEditableWarning",
  "suppressHydrationWarning",
  "tabIndex",
  "tabindex",
  "then",
  "type",
])
const apiNames = new Set([
  "action",
  "attrs",
  "behaviors",
  "event",
  "focusFor",
  "guestItems",
  "present",
  "readAttrs",
  "displayOrder",
  "get",
  "set",
  "subscribe",
  "destroy",
  "options",
])
const keys = [
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "mod+Home",
  "mod+End",
  "PageUp",
  "PageDown",
  " ",
  "Enter",
  "Escape",
] as const
const kinds = ["string", "number", "boolean", "list"] as const

function requireValue(condition: unknown, subject: string): asserts condition {
  if (!condition) {
    throw new TypeError(`Invalid guest primitive: ${subject}`)
  }
}

function record(value: unknown, subject: string): GuestRecord {
  requireValue(
    value !== null && typeof value === "object" && !Array.isArray(value),
    subject
  )
  return value as GuestRecord
}

function fields(value: unknown, subject: string, allowed: readonly string[]) {
  const shape = record(value, subject)
  for (const key of Object.keys(shape)) {
    requireValue(allowed.includes(key), `${subject}.${key}`)
  }
  return shape
}

function oneOf<T extends string>(
  value: unknown,
  choices: readonly T[],
  subject: string
): T {
  requireValue(
    choices.some((choice) => choice === value),
    subject
  )
  return value as T
}

function list(value: unknown, subject: string): Data[] {
  requireValue(Array.isArray(value), subject)
  return value
}

function strings(value: unknown, subject: string): string[] {
  return list(value, subject).map((item) => string(item, subject))
}

function string(value: unknown, subject: string): string {
  requireValue(typeof value === "string", subject)
  return value
}

function boolean(value: unknown, subject: string): boolean {
  requireValue(typeof value === "boolean", subject)
  return value
}

function integer(
  value: unknown,
  min: number,
  max: number,
  subject: string
): number {
  requireValue(
    typeof value === "number" &&
      Number.isInteger(value) &&
      value >= min &&
      value <= max,
    subject
  )
  return value
}

function callback(value: unknown, subject: string) {
  if (value === undefined) {
    return false
  }
  requireValue(fields(value, subject, ["callback"]).callback === true, subject)
  return true
}

function identifier(value: unknown, subject: string): string {
  const name = string(value, subject)
  requireValue(
    /^[a-z][A-Za-z0-9]{0,47}$/.test(name) &&
      !reservedProps.has(name) &&
      !nativeKeys.has(name),
    subject
  )
  return name
}

function property(value: unknown, subject: string) {
  const name = identifier(value, subject)
  requireValue(!/^on/i.test(name), subject)
  return name
}

function optionSchema(
  value: unknown,
  subject: string,
  allowCallbacks: true
): Schema
function optionSchema(
  value: unknown,
  subject: string,
  allowCallbacks?: false
): Record<string, Kind>
function optionSchema(
  value: unknown,
  subject: string,
  allowCallbacks = false
): Schema {
  return Object.fromEntries(
    Object.entries(record(value, subject)).map(([key, value]) => {
      const field = `${subject}.${key}`
      const kind = oneOf(
        value,
        allowCallbacks ? [...kinds, "callback"] : kinds,
        field
      )
      return [
        kind === "callback" ? identifier(key, field) : property(key, field),
        kind,
      ]
    })
  )
}

function dataValue(
  value: unknown,
  kind: Schema[string],
  subject: string
): Data {
  if (kind === "list") {
    return strings(value, subject)
  }
  requireValue(
    kind !== "callback" &&
      typeof value === kind &&
      (typeof value !== "number" || Number.isFinite(value)),
    subject
  )
  return value as Data
}

function project(props: Record<string, unknown>, schema: Schema): GuestRecord {
  const out: GuestRecord = {}
  for (const [key, kind] of Object.entries(schema)) {
    if (
      kind !== "callback" &&
      Object.hasOwn(props, key) &&
      props[key] !== undefined
    ) {
      out[key] = dataValue(props[key], kind, key)
    }
  }
  return out
}

function distinct<T>(values: T[], subject: string): T[] {
  requireValue(new Set(values).size === values.length, subject)
  return values
}

function agentItems(value: unknown) {
  return list(value, "agent items").map((item) => {
    const { value, label } = fields(item, "agent item", ["value", "label"])
    return {
      value: string(value, "item value"),
      label: string(label, "item label"),
    }
  })
}

function metadata(
  value: unknown,
  tags: Readonly<Record<string, GuestTag>>
): Metadata {
  const config = fields(value, "definition", [
    "name",
    "options",
    "controlled",
    "state",
    "api",
    "slots",
    "agent",
  ])
  const name = string(config.name, "name")
  requireValue(/^[a-z][a-z0-9-]{0,47}$/.test(name), "name")
  requireValue(
    callback(config.state, "state") && callback(config.api, "api"),
    "state and api"
  )
  const options = optionSchema(config.options ?? {}, "options", true)
  const controlled = distinct(
    strings(config.controlled ?? [], "controlled"),
    "duplicate controlled key"
  )
  const allowedCallbacks = new Set(
    controlled.map((key) => `on${key[0]?.toUpperCase()}${key.slice(1)}Change`)
  )
  for (const key of controlled) {
    requireValue(
      Object.hasOwn(options, key) && options[key] !== "callback",
      `controlled.${key}`
    )
  }
  for (const [key, kind] of Object.entries(options)) {
    requireValue(
      kind !== "callback" || allowedCallbacks.has(key),
      `options.${key}`
    )
  }

  const slots: Record<string, Slot> = Object.create(null)
  for (const [key, value] of Object.entries(record(config.slots, "slots"))) {
    requireValue(
      /^[a-z][a-z0-9]*(?:-[a-z][a-z0-9]*)*$/.test(key) &&
        key.length <= 48 &&
        !reservedProps.has(key),
      `slot name ${key}`
    )
    requireValue(Object.hasOwn(tags, key), `missing tag for ${key}`)
    const tag = validateTag(tags[key])
    const slot = fields(value, `slot ${key}`, [
      "role",
      "props",
      "keys",
      "attrs",
      "present",
      "press",
      "keydown",
      "on",
      "navigate",
    ])
    const on =
      slot.on === undefined ? {} : fields(slot.on, "slot.on", ["keydown"])
    requireValue(
      slot.keydown === undefined || on.keydown === undefined,
      "one slot keydown callback"
    )
    const role =
      slot.role === undefined
        ? undefined
        : validateAttrs({ role: slot.role }, tag).role
    slots[key] = {
      tag,
      role,
      props: optionSchema(slot.props ?? {}, "slot props"),
      keys: distinct(
        list(slot.keys ?? [], "slot.keys").map((key) =>
          oneOf(key, keys, "key")
        ),
        "duplicate slot key"
      ),
      attrs: callback(slot.attrs, "attrs"),
      present: callback(slot.present, "present"),
      press: callback(slot.press, "press"),
      keydown: callback(slot.keydown ?? on.keydown, "keydown"),
      navigate: callback(slot.navigate, "navigate"),
    }
  }
  requireValue(Object.hasOwn(slots, "root"), "root slot")
  requireValue(
    Object.keys(tags).every((key) => Object.hasOwn(slots, key)),
    "tag without a declared slot"
  )

  const agent = fields(config.agent ?? {}, "agent", [
    "actions",
    "items",
    "shown",
  ])
  const actions = distinct(
    strings(agent.actions ?? [], "agent.actions").map((item) =>
      apiIdentifier(item)
    ),
    "duplicate agent action"
  )
  return {
    name,
    options,
    controlled,
    slots,
    actions,
    hasItems: callback(agent.items, "agent.items"),
    hasShown: callback(agent.shown, "agent.shown"),
  }
}

function apiIdentifier(value: unknown) {
  const name = property(value, "api member")
  requireValue(!apiNames.has(name), `reserved api member ${name}`)
  return name
}

export {
  agentItems,
  apiIdentifier,
  boolean,
  callback,
  dataValue,
  fields,
  integer,
  metadata,
  oneOf,
  project,
  property,
  record,
  requireValue,
  string,
  strings,
}
export type { GuestKey, GuestRecord, Metadata, Slot }
