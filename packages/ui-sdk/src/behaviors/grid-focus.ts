import { createGridFocus } from "@ui-sdk/core"
import type { PrimitiveContext } from "@ui-sdk/core"
import type {
  GridSpec,
  NativePart,
  NativeProps,
  NativeState,
} from "../bridge-behaviors.js"
import { integer } from "../bridge-validation.js"

function gridFocus(
  context: PrimitiveContext<NativeProps, NativeState, string>,
  spec: GridSpec,
  disabled: (state: NativeState, cell: { row: number; col: number }) => boolean
) {
  return {
    native: createGridFocus(context, {
      key: "ts0ActiveCell",
      rows: () => spec.rows,
      cols: () => spec.cols,
      disabled: spec.disabled
        ? (cell) => disabled(context.store.get(), cell)
        : undefined,
    }),
    cell: ({ props }: NativePart) => ({
      row: integer(props.row, 0, spec.rows - 1, "grid row"),
      col: integer(props.col, 0, spec.cols - 1, "grid col"),
    }),
  }
}

export { gridFocus }
