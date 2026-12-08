import type { Data } from "@ts0/core"
import { byCell, selects } from "@ui-sdk/core"
import type { Attrs, GridCell, Part } from "@ui-sdk/core"
import type { gridFocus } from "./behaviors/grid-focus.js"
import type { reorderBehavior } from "./behaviors/reorder.js"
import type { rovingFocus } from "./behaviors/roving-focus.js"
import type { Why } from "./behaviors/selection.js"
import type {
  BehaviorSpecs,
  NativePart,
  NativeProps,
  NativeState,
} from "./bridge-behaviors.js"
import { eventData } from "./bridge-turn.js"
import type { agentItems, GuestKey, Slot } from "./bridge-validation.js"

type EventMode = "keydown" | "press" | "navigate"
type PublicState = { order: string[] }
type Api = {
  attrs: (slot: string, state: NativeState, part: NativePart) => Attrs
  present: (slot: string, state: NativeState, part: NativePart) => boolean
  event: (
    mode: EventMode,
    slot: string,
    part: NativePart,
    data: Data,
    why: Why
  ) => boolean
  behaviors: {
    roving?: ReturnType<typeof rovingFocus>
    grid?: ReturnType<typeof gridFocus>
    reorder?: ReturnType<typeof reorderBehavior>
  }
  guestItems: () => ReturnType<typeof agentItems>
  displayOrder: (state: NativeState) => string[]
}

type RuntimePart = Part<NativeState, Api, NativeProps>
function slotDefinition(
  name: string,
  spec: Slot,
  { roving, grid, reorder }: BehaviorSpecs
) {
  const useRoving = roving?.slot === name
  const useGrid = grid?.slot === name
  const useReorder = reorder?.slot === name
  const managedFocus = useRoving || useGrid
  const hasKeys = managedFocus || useReorder || spec.keydown
  type Context = Pick<RuntimePart, "api" | "key" | "props"> & {
    el?: HTMLElement
  }

  const definition = {
    props: spec.props,
    selects: grid
      ? selects<NativeState, Api, NativeProps>({
          ts0ActiveCell: useGrid
            ? {
                values: (part) =>
                  byCell.values({ props: part.api.behaviors.grid!.cell(part) }),
                moved: (previous, next, notify) =>
                  byCell.moved(
                    previous as GridCell | null,
                    next as GridCell | null,
                    notify
                  ),
              }
            : [],
        })
      : undefined,
    focus: managedFocus
      ? ("roving" as const)
      : { none: "Focus is managed by the browser or a child slot." },
    keys: hasKeys
      ? Array.from(
          new Set<GuestKey>([
            ...spec.keys,
            ...(managedFocus || useReorder
              ? ([
                  "ArrowUp",
                  "ArrowDown",
                  "ArrowLeft",
                  "ArrowRight",
                  "Home",
                  "End",
                ] as const)
              : []),
            ...(useGrid
              ? (["mod+Home", "mod+End", "PageUp", "PageDown"] as const)
              : []),
            ...(useReorder ? ([" ", "Enter", "Escape"] as const) : []),
          ])
        )
      : { none: "Keys are handled by a child slot or the browser." },
    present: spec.present
      ? (state: NativeState, part: Context) =>
          part.api.present(name, state, part)
      : undefined,
    attrs: (state: NativeState, part: Context): Attrs => {
      const attrs = part.api.attrs(name, state, part)
      const { grid, roving } = part.api.behaviors
      const tabIndex =
        useGrid && grid
          ? grid.native.tabIndex(state, grid.cell(part))
          : useRoving && roving
            ? roving.tabIndex(state, part)
            : undefined
      return tabIndex === undefined ? attrs : { ...attrs, tabindex: tabIndex }
    },
    press: spec.press
      ? (part: Context, event?: Event) => {
          part.api.event("press", name, part, eventData(event), {
            reason: "item-press",
            event,
          })
        }
      : { none: "This slot does not activate on press." },
    on: {
      ...(hasKeys && {
        keydown: (event: KeyboardEvent, part: Context) => {
          const { grid, roving, reorder } = part.api.behaviors
          if (
            (useReorder && reorder?.native.keydown(event, part.key)) ||
            (useGrid && grid?.native.keydown(event))
          ) {
            return
          }
          const moved = useRoving && part.el && roving?.keydown(event, part.el)
          if (moved) {
            if (spec.navigate) {
              part.api.event("navigate", name, part, moved, {
                reason: "list-navigation",
                event,
              })
            }
            return
          }
          const key =
            (event.metaKey || event.ctrlKey) &&
            (event.key === "Home" || event.key === "End")
              ? `mod+${event.key}`
              : event.key
          if (
            spec.keydown &&
            spec.keys.some((handled) => handled === key) &&
            part.api.event("keydown", name, part, eventData(event), {
              reason: "item-press",
              event,
            })
          ) {
            event.preventDefault()
          }
        },
      }),
      ...((useGrid || useReorder) && {
        pointerdown: (event: PointerEvent, part: Context) => {
          const { grid, reorder } = part.api.behaviors
          if (useGrid && grid) {
            grid.native.focus(grid.cell(part), {
              reason: "item-press",
              event,
            })
          }
          if (useReorder) {
            reorder?.native.pointerdown(event, part.key)
          }
        },
      }),
    },
    bind:
      managedFocus || useReorder
        ? (el: HTMLElement, part: RuntimePart) => {
            const { grid, roving, reorder } = part.api.behaviors
            const unbindRoving = useRoving && roving?.bind(el, part)
            const unbindGrid = useGrid && grid?.native.bind(el, grid.cell(part))
            const unbindReorder = useReorder && reorder?.native.bind(el, part)
            return () => {
              if (unbindRoving) {
                unbindRoving()
              }
              if (unbindGrid) {
                unbindGrid()
              }
              if (unbindReorder) {
                unbindReorder()
              }
            }
          }
        : undefined,
    state:
      name === "root" && reorder
        ? (state: NativeState, { api }: Context) => ({
            order: api.displayOrder(state),
          })
        : undefined,
  }
  return spec.role
    ? {
        ...definition,
        role: () => spec.role as never,
        roles: [spec.role as never],
      }
    : definition
}

export { slotDefinition }
export type { Api, PublicState }
