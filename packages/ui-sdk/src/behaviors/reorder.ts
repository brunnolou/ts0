import { createReorder } from "@ui-sdk/core"
import type { PrimitiveContext } from "@ui-sdk/core"
import type {
  NativePart,
  NativeProps,
  NativeState,
  ReorderSpec,
} from "../bridge-behaviors.js"
import { strings } from "../bridge-validation.js"
import type { Why } from "./selection.js"

function reorderBehavior(
  context: PrimitiveContext<NativeProps, NativeState, string>,
  spec: ReorderSpec,
  change: (key: string, value: string[], why: Why) => boolean,
  readState: () => NativeState,
  disabled: (part: NativePart) => boolean,
  accept: (next: string[]) => boolean
) {
  const native = createReorder<NativeState, NativeProps>(context, {
    slot: spec.slot,
    key: spec.key,
    draft: "reorderDraft",
    preview: spec.preview,
    createAutoScroll: false,
    disabled,
    set: (value, why) => accept(value) && change(spec.key, value, why),
  })
  function canMove(key: string) {
    return (
      strings(readState()[spec.key], "reorder order").includes(key) &&
      !disabled({ key, props: context.props(spec.slot, key) ?? { value: key } })
    )
  }
  return {
    native,
    grab: (key: string) => canMove(key) && native.grab(key),
    move: (key: string, index: number) =>
      canMove(key) &&
      index < strings(readState()[spec.key], "reorder order").length &&
      native.move(key, index),
  }
}

export { reorderBehavior }
