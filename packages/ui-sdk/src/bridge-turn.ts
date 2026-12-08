import type { Arg, Data } from "@ts0/core"
import {
  dataValue,
  fields,
  integer,
  property,
  requireValue,
  string,
} from "./bridge-validation.js"
import type { GuestRecord, Metadata } from "./bridge-validation.js"
import type { BehaviorSpecs } from "./bridge-behaviors.js"
import type { Why } from "./behaviors/selection.js"

type Change = (key: string, value: GuestRecord[string], why: Why) => boolean
type Select = (
  action: "toggle" | "select" | "clear",
  key: string,
  why: Why
) => boolean
type Move = {
  move: (key: string, index: number) => boolean
  grab: (key: string) => boolean
}

function validatePatches(
  patches: GuestRecord[],
  state: GuestRecord,
  controlled: readonly string[],
  rovingKey?: string
) {
  const update: GuestRecord = {}
  for (const patch of patches) {
    for (const [key, value] of Object.entries(patch)) {
      property(key, `state patch.${key}`)
      requireValue(
        Object.hasOwn(state, key) &&
          !controlled.includes(key) &&
          key !== rovingKey,
        `state patch.${key}`
      )
      update[key] = value
    }
  }
  return update
}

function reason(value: unknown, fallback: string) {
  if (value === undefined) {
    return fallback
  }
  requireValue(
    typeof value === "string" && /^[a-z][a-z0-9-]{0,63}$/.test(value),
    "change reason"
  )
  return value
}

function prepareCommand(
  raw: Arg,
  meta: Metadata,
  specs: BehaviorSpecs,
  why: Why,
  change: Change,
  selection?: Select,
  reorder?: Move
) {
  if (raw === undefined) {
    return undefined
  }
  const { kind } = raw as GuestRecord
  if (kind === "change") {
    const {
      key: rawKey,
      value,
      reason: rawReason,
    } = fields(raw, "change", ["kind", "key", "value", "reason"])
    const key = string(rawKey, "change key")
    requireValue(
      meta.controlled.includes(key) &&
        key !== specs.selection?.key &&
        key !== specs.reorder?.key,
      "change key"
    )
    const next = dataValue(value, meta.options[key]!, key)
    const details = { ...why, reason: reason(rawReason, why.reason) }
    return () => change(key, next, details)
  }
  if (kind === "toggle" || kind === "select" || kind === "clear") {
    const command = fields(
      raw,
      kind,
      kind === "clear" ? ["kind", "reason"] : ["kind", "key", "reason"]
    )
    requireValue(selection, "selection behavior")
    const key = kind === "clear" ? "" : string(command.key, "selection key")
    const details = { ...why, reason: reason(command.reason, why.reason) }
    return () => selection(kind, key, details)
  }
  requireValue(
    (kind === "move" || kind === "grab") && reorder,
    "reorder behavior command"
  )
  const command = fields(
    raw,
    kind,
    kind === "grab" ? ["kind", "key"] : ["kind", "key", "index"]
  )
  const key = string(command.key, "reorder key")
  if (kind === "grab") {
    return () => reorder.grab(key)
  }
  const index = integer(
    command.index,
    0,
    Number.MAX_SAFE_INTEGER,
    "reorder index"
  )
  return () => reorder.move(key, index)
}

function eventData(event?: Event): Data {
  if (!event) {
    return null
  }
  if (event.type !== "keydown") {
    return { type: event.type }
  }
  const { key, altKey, ctrlKey, metaKey, shiftKey, repeat } =
    event as KeyboardEvent
  return { type: "keydown", key, altKey, ctrlKey, metaKey, shiftKey, repeat }
}

export { eventData, prepareCommand, validatePatches }
