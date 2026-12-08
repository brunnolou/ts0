import type { Data } from "@ts0/core"
import { createChange, definePrimitive } from "@ui-sdk/core"
import type { PrimitiveContext, SlotDefinition } from "@ui-sdk/core"
import { createParts } from "@ui-sdk/react/primitive"
import type { PartProps } from "@ui-sdk/react/primitive"
import type { ComponentType } from "react"
import { gridFocus } from "./behaviors/grid-focus.js"
import { reorderBehavior } from "./behaviors/reorder.js"
import { rovingFocus } from "./behaviors/roving-focus.js"
import { selectionBehavior } from "./behaviors/selection.js"
import type { Why } from "./behaviors/selection.js"
import {
  allowedBehaviors,
  behaviorSpecs,
  orientations,
} from "./bridge-behaviors.js"
import type {
  NativePart,
  NativeProps,
  NativeState,
} from "./bridge-behaviors.js"
import { createStateCache } from "./bridge-cache.js"
import { slotDefinition } from "./bridge-slots.js"
import type { Api, PublicState } from "./bridge-slots.js"
import { prepareCommand, validatePatches } from "./bridge-turn.js"
import {
  agentItems,
  boolean,
  dataValue,
  metadata,
  oneOf,
  project,
  property,
  record,
  requireValue,
  strings,
} from "./bridge-validation.js"
import type { GuestRecord, Metadata } from "./bridge-validation.js"
import { createGuestVm } from "./bridge-vm.js"
import type { VmOptions } from "./bridge-vm.js"
import { validateAttrs } from "./safety.js"
import type { GuestTag } from "./safety.js"
import type { UiSdkBehaviorName } from "./types.js"

type CompileGuestPrimitiveOptions = VmOptions & {
  tags: Readonly<Record<string, GuestTag>>
  behaviors?: readonly UiSdkBehaviorName[]
}

type GuestParts = Record<
  string,
  ComponentType<PartProps<"div", PublicState> & NativeProps>
>
type GuestVm = ReturnType<typeof createGuestVm>

function guestState(state: NativeState): GuestRecord {
  const { ts0ActiveCell: _grid, ts0RovingStop: _roving, ...guest } = state
  return guest
}

function initialize(vm: GuestVm, meta: Metadata, options: NativeProps) {
  const raw = record(vm.initialize(project(options, meta.options)), "state")
  for (const key of Object.keys(raw)) {
    property(key, `state.${key}`)
  }
  for (const key of meta.controlled) {
    dataValue(raw[key], meta.options[key]!, `state.${key}`)
  }
  return raw
}

function compileGuestPrimitive(
  source: string,
  { tags, behaviors, ...options }: CompileGuestPrimitiveOptions
) {
  const vm = createGuestVm(source, options)
  const meta = metadata(vm.inspect(), tags)
  const grants = allowedBehaviors(behaviors)
  const initial = initialize(vm, meta, {})
  const specs = behaviorSpecs(vm.invoke("api", "", initial).value, meta, grants)
  if (specs.selection) {
    strings(initial[specs.selection.order], "selection order")
  }
  const controlledOptions = Object.fromEntries(
    meta.controlled.map((key) => [key, meta.options[key]!])
  )
  function init(options: NativeProps): NativeState {
    const state = { ...initialize(vm, meta, options) }
    if (specs.roving) {
      const key = specs.roving.key
      const value = state[key]
      requireValue(
        value === undefined || value === null || typeof value === "string",
        "roving state key"
      )
      state[key] ??= null
    }
    if (specs.grid) {
      state.ts0ActiveCell = null
    }
    if (specs.reorder) {
      state.reorderDraft = null
    }
    if (specs.selection) {
      strings(state[specs.selection.order], "selection order")
    }
    return state
  }

  const primitive = definePrimitive<
    NativeProps,
    NativeState,
    Api,
    Record<string, SlotDefinition<NativeState, Api, NativeProps, PublicState>>
  >({
    name: meta.name,
    options: meta.options,
    controlled: meta.controlled,
    state: init,
    sync: (props) => project(props, controlledOptions),
    api: nativeApi,
    slots: (slot) =>
      Object.fromEntries(
        Object.entries(meta.slots).map(([name, spec]) => [
          name,
          slot<NativeProps, PublicState>(slotDefinition(name, spec, specs)),
        ])
      ),
    agent: {
      actions: meta.actions,
      items: meta.hasItems ? (api) => api.guestItems() : undefined,
      shown: meta.hasShown
        ? (state) => {
            const guest = guestState(state)
            return boolean(
              vm.invoke("shown", "", guest, [guest]).value,
              "agent.shown"
            )
          }
        : undefined,
    },
  })

  function nativeApi(
    context: PrimitiveContext<NativeProps, NativeState, string>
  ): Api {
    const change = createChange(context)
    const memo = createStateCache()
    const clean = (state: NativeState) => guestState(state)
    const partData = (slot: string, part: NativePart) => ({
      key: part.key,
      props: project(part.props, meta.slots[slot]!.props),
    })
    function predicate(
      name: string,
      callback: string,
      state: NativeState,
      args: Data[],
      includeState = true
    ) {
      const guest = clean(state)
      return memo(guest, ["predicate", name, callback, args], () => {
        const value = vm.invoke("predicate", name, guest, [
          callback,
          includeState ? [guest, ...args] : args,
        ]).value
        return callback === "orientation"
          ? oneOf(value, orientations, callback)
          : boolean(value, callback)
      })
    }
    const { grid: g, roving: r, selection: s, reorder: d } = specs
    const roving =
      r &&
      rovingFocus(
        context,
        r,
        (name, state, args) =>
          predicate(r.name, name, state, args, name === "claims"),
        (part) => partData(r.slot, part)
      )
    const grid =
      g &&
      gridFocus(context, g, (state, cell) =>
        boolean(predicate(g.name, "disabled", state, [cell]), "grid.disabled")
      )
    let staged: NativeState | undefined
    const currentState = () => staged ?? context.store.get()
    function accepts(name: string, next: string[]) {
      return boolean(
        predicate(name, "accept", currentState(), [next]),
        "accept"
      )
    }
    const selection =
      s &&
      selectionBehavior(
        context,
        s,
        change,
        currentState,
        (key) =>
          !s.selectable ||
          boolean(
            predicate(s.name, "selectable", currentState(), [key]),
            "selectable"
          ),
        (next) => !s.accept || accepts(s.name, next)
      )
    const reorder =
      d &&
      reorderBehavior(
        context,
        d,
        change,
        currentState,
        (part) =>
          d.disabled &&
          boolean(
            predicate(d.name, "disabled", currentState(), [
              partData(d.slot, part),
            ]),
            "reorder.disabled"
          ),
        (next) => !d.accept || accepts(d.name, next)
      )
    function run(mode: string, name: string, args: readonly Data[], why: Why) {
      const state = context.store.get()
      const result = vm.invoke(mode, name, clean(state), args, true)
      const patch = validatePatches(
        result.patches,
        state,
        meta.controlled,
        r?.key
      )
      if (s && Object.hasOwn(patch, s.order)) {
        strings(patch[s.order], "selection order")
      }
      const effect = prepareCommand(
        result.command,
        meta,
        specs,
        why,
        change,
        selection,
        reorder
      )
      requireValue(
        result.value === undefined ||
          result.value === null ||
          typeof result.value === "boolean",
        `${mode} return value`
      )
      if (result.value === false || result.value === null) {
        return false
      }
      const changed = Object.keys(patch).length > 0
      if (effect) {
        staged = changed ? { ...state, ...patch } : state
        let applied = false
        try {
          applied = effect()
        } finally {
          staged = undefined
        }
        if (!applied) {
          return false
        }
      }
      if (changed) {
        context.store.set(patch)
      }
      return result.value === true || effect !== undefined || changed
    }

    return {
      ...Object.fromEntries(
        meta.actions.map((name) => [
          name,
          (...args: Data[]) => {
            if (!run("action", name, args, { reason: "imperative" })) {
              throw new Error(`Guest action "${name}" was refused.`)
            }
          },
        ])
      ),
      attrs: (name, state, part) => {
        const spec = meta.slots[name]!
        const guest = clean(state)
        const data = partData(name, part)
        return memo(guest, ["attrs", name, data], () => {
          const attrs = validateAttrs(
            spec.attrs
              ? vm.invoke("attrs", name, guest, [guest, data]).value
              : {},
            spec.tag
          )
          requireValue(
            !spec.role || !attrs.role || attrs.role === spec.role,
            `slot ${name} role`
          )
          return attrs
        })
      },
      present: (name, state, part) => {
        const guest = clean(state)
        const data = partData(name, part)
        return memo(guest, ["present", name, data], () =>
          boolean(
            vm.invoke("present", name, guest, [guest, data]).value,
            "present"
          )
        )
      },
      event: (mode, name, part, data, why) =>
        run(mode, name, [data, partData(name, part)], why),
      behaviors: { grid, roving, reorder },
      guestItems: () =>
        agentItems(vm.invoke("items", "", clean(context.store.get())).value),
      displayOrder: (state) => reorder?.native.order(state) ?? [],
    }
  }

  const slotTags = Object.fromEntries(
    Object.entries(meta.slots).map(([name, { tag }]) => [name, tag])
  )
  const parts = createParts(primitive, slotTags) as unknown as GuestParts
  return { primitive, parts, metadata: meta, metrics: vm.metrics }
}

type CompiledGuestPrimitive = ReturnType<typeof compileGuestPrimitive>

export { compileGuestPrimitive }
export type { CompiledGuestPrimitive, CompileGuestPrimitiveOptions, GuestParts }
