import type { Data } from "@ts0/core"
import {
  apiIdentifier,
  boolean,
  callback,
  fields,
  integer,
  oneOf,
  property,
  record,
  requireValue,
  string,
} from "./bridge-validation.js"
import type { Metadata } from "./bridge-validation.js"
import {
  behaviorNames,
  defaultBehaviors,
  type UiSdkBehaviorName,
} from "./types.js"

const behaviorKinds = Object.keys(
  behaviorNames
) as (keyof typeof behaviorNames)[]
const orientations = ["horizontal", "vertical", "both"] as const

type Orientation = (typeof orientations)[number]

type RovingSpec = {
  name: string
  slot: string
  key: string
  orientation: Orientation | "callback"
  loop: boolean | "callback"
  remember: boolean
  preferred: boolean
  claims: boolean
}

type GridSpec = {
  name: string
  slot: string
  rows: number
  cols: number
  disabled: boolean
}

type SelectionSpec = {
  name: string
  key: string
  order: string
  multiple: boolean
  selectable: boolean
  accept: boolean
}

type ReorderSpec = {
  name: string
  slot: string
  key: string
  disabled: boolean
  accept: boolean
  preview: boolean
}

type BehaviorSpecs = {
  roving?: RovingSpec
  grid?: GridSpec
  selection?: SelectionSpec
  reorder?: ReorderSpec
}

function allowedBehaviors(
  value: readonly UiSdkBehaviorName[] = defaultBehaviors
) {
  return new Set(
    value.map((name) => oneOf(name, defaultBehaviors, "behavior grant"))
  )
}

function optionalBoolean(value: unknown, fallback: boolean, subject: string) {
  return value === undefined ? fallback : boolean(value, subject)
}

function behaviorSpecs(
  value: unknown,
  meta: Metadata,
  grants: Set<UiSdkBehaviorName>
) {
  const shape = record(value, "api")
  const behaviors: BehaviorSpecs = {}
  const methods: string[] = []
  function slot(value: unknown, subject: string, grid = false) {
    const name = string(value, `${subject}.slot`)
    requireValue(
      name !== "root" && Object.hasOwn(meta.slots, name),
      `${subject}.slot`
    )
    const { props } = meta.slots[name]!
    requireValue(
      props.value === "string",
      `${subject} slot requires a string value prop`
    )
    if (grid) {
      requireValue(
        props.row === "number" && props.col === "number",
        "grid cell requires row and col props"
      )
    }
    return name
  }

  function listKey(value: unknown, subject: string) {
    const key = property(value, subject)
    requireValue(
      meta.controlled.includes(key) && meta.options[key] === "list",
      subject
    )
    return key
  }

  for (const [member, value] of Object.entries(shape)) {
    const name = apiIdentifier(member)
    const shape = record(value, `api.${name}`)
    if (shape.callback !== undefined) {
      requireValue(callback(shape, `api.${name}`), `api.${name}`)
      methods.push(name)
      continue
    }
    const { kind: rawKind, options } = fields(shape, `api.${name}`, [
      "kind",
      "options",
    ])
    const kind = oneOf(rawKind, behaviorKinds, "behavior kind")
    const grant = behaviorNames[kind]
    requireValue(grants.has(grant), `behavior ${grant} is not granted`)
    requireValue(!behaviors[kind], `duplicate behavior ${kind}`)
    if (kind === "roving") {
      const o = fields(options, kind, [
        "slot",
        "key",
        "orientation",
        "loop",
        "remember",
        "preferred",
        "claims",
      ])
      behaviors.roving = {
        name,
        slot: slot(o.slot, kind),
        key:
          o.key === undefined ? "ts0RovingStop" : property(o.key, "roving.key"),
        orientation:
          typeof o.orientation === "object" &&
          callback(o.orientation, "orientation")
            ? "callback"
            : oneOf(o.orientation ?? "vertical", orientations, "orientation"),
        loop:
          typeof o.loop === "object" && callback(o.loop, "loop")
            ? "callback"
            : optionalBoolean(o.loop, false, "loop"),
        remember: optionalBoolean(o.remember, true, "remember"),
        preferred: callback(o.preferred, "preferred"),
        claims: callback(o.claims, "claims"),
      }
    } else if (kind === "grid") {
      const o = fields(options, kind, ["slot", "rows", "cols", "disabled"])
      behaviors.grid = {
        name,
        slot: slot(o.slot, kind, true),
        rows: integer(o.rows, 1, 100, "grid.rows"),
        cols: integer(o.cols, 1, 100, "grid.cols"),
        disabled: callback(o.disabled, "disabled"),
      }
    } else if (kind === "selection") {
      const o = fields(options, kind, [
        "key",
        "order",
        "multiple",
        "selectable",
        "accept",
      ])
      behaviors.selection = {
        name,
        key: listKey(o.key, "selection.key"),
        order: property(o.order, "selection.order"),
        multiple: optionalBoolean(o.multiple, false, "multiple"),
        selectable: callback(o.selectable, "selectable"),
        accept: callback(o.accept, "selection.accept"),
      }
    } else {
      const o = fields(options, kind, [
        "slot",
        "key",
        "disabled",
        "accept",
        "preview",
      ])
      behaviors.reorder = {
        name,
        slot: slot(o.slot, kind),
        key: listKey(o.key, "reorder.key"),
        disabled: callback(o.disabled, "disabled"),
        accept: callback(o.accept, "reorder.accept"),
        preview: optionalBoolean(o.preview, false, "reorder.preview"),
      }
    }
  }
  for (const action of meta.actions) {
    requireValue(
      methods.includes(action),
      `agent action ${action} is missing from api`
    )
  }
  requireValue(
    !behaviors.roving || !behaviors.grid,
    "only one focus behavior per primitive"
  )
  requireValue(
    !behaviors.roving || !meta.controlled.includes(behaviors.roving.key),
    "roving key must not be controlled"
  )
  requireValue(
    !behaviors.selection || behaviors.selection.key !== behaviors.reorder?.key,
    "behavior state keys must be distinct"
  )
  return behaviors
}

type NativeState = Record<string, Data>
type NativeProps = Record<string, unknown>
type NativePart = { key: string; props: NativeProps }

export { allowedBehaviors, behaviorSpecs, orientations }
export type {
  BehaviorSpecs,
  GridSpec,
  NativePart,
  NativeProps,
  NativeState,
  ReorderSpec,
  RovingSpec,
  SelectionSpec,
}
