import { createRovingFocus } from "@ui-sdk/core"
import type { PrimitiveContext } from "@ui-sdk/core"
import { orientations } from "../bridge-behaviors.js"
import type {
  NativePart,
  NativeProps,
  NativeState,
  RovingSpec,
} from "../bridge-behaviors.js"
import { boolean, oneOf } from "../bridge-validation.js"
import type { GuestRecord } from "../bridge-validation.js"
import type { Data } from "@ts0/core"

function rovingFocus(
  context: PrimitiveContext<NativeProps, NativeState, string>,
  spec: RovingSpec,
  call: (name: string, state: NativeState, args: Data[]) => unknown,
  partData: (part: NativePart) => GuestRecord
) {
  const predicate = (name: string, state: NativeState, args: Data[]) =>
    boolean(call(name, state, args), `roving.${name}`)
  return createRovingFocus<NativeState, NativeProps>(context, {
    slot: spec.slot,
    key: spec.key,
    remember: spec.remember,
    orientation: () =>
      spec.orientation === "callback"
        ? oneOf(
            call("orientation", context.store.get(), []),
            orientations,
            "orientation"
          )
        : spec.orientation,
    loop: () =>
      spec.loop === "callback"
        ? predicate("loop", context.store.get(), [])
        : spec.loop,
    preferred: spec.preferred
      ? (part) => predicate("preferred", context.store.get(), [partData(part)])
      : undefined,
    claims: spec.claims
      ? (state, part) => predicate("claims", state, [partData(part)])
      : undefined,
  })
}

export { rovingFocus }
