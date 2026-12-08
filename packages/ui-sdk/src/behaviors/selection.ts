import { createSelection } from "@ui-sdk/core"
import type { PrimitiveContext } from "@ui-sdk/core"
import type {
  NativeProps,
  NativeState,
  SelectionSpec,
} from "../bridge-behaviors.js"
import { strings } from "../bridge-validation.js"

type Why = { reason: string; event?: Event }
type SelectionAction = "toggle" | "select" | "clear"

function selectionBehavior(
  context: PrimitiveContext<NativeProps, NativeState, string>,
  spec: SelectionSpec,
  change: (key: string, value: string[], why: Why) => boolean,
  readState: () => NativeState,
  selectable: (key: string) => boolean,
  accept: (next: string[]) => boolean
) {
  let outcome: { accepted: boolean } | undefined
  const order = () => strings(readState()[spec.order], "selection order")
  function set(value: string[], why: Why) {
    const accepted = accept(value) && change(spec.key, value, why)
    if (outcome) {
      outcome.accepted = accepted
    }
    return accepted
  }
  const native = createSelection(context, {
    key: spec.key,
    order,
    multiple: () => spec.multiple,
    selectable,
    set,
  })
  return (action: SelectionAction, key: string, why: Why) => {
    if (action === "clear") {
      const accepted = set([], why)
      if (accepted) {
        native.setAnchor(null)
      }
      return accepted
    }
    if (!order().includes(key) || !selectable(key)) {
      return false
    }
    const previous = outcome
    outcome = { accepted: false }
    try {
      if (action === "select") {
        native.choose(key, why)
      } else {
        native.toggle(key, why)
      }
      return outcome.accepted
    } finally {
      outcome = previous
    }
  }
}

export { selectionBehavior }
export type { Why }
