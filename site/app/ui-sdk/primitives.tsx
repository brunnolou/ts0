"use client"

import {
  createChange,
  createGridFocus,
  createReorder,
  createRovingFocus,
  createSelection,
  definePrimitive,
  type ChangeDetails,
  type GridCell,
  type ReorderDraft,
  type ReorderReason,
} from "@ui-sdk/core"
import { createParts } from "@ui-sdk/react/primitive"
import { Children, isValidElement, useId, useMemo, type ReactNode } from "react"

type ReorderOptions = {
  value: string[]
  onValueChange: (
    value: string[],
    details: ChangeDetails<ReorderReason>
  ) => void
}

const priorityReorderPrimitive = definePrimitive({
  name: "priority-reorder",
  options: { value: "value", onValueChange: "callback" },
  controlled: ["value"],
  state: (options: ReorderOptions) => ({
    value: options.value,
    moving: null as ReorderDraft | null,
    focused: null as string | null,
  }),
  sync: (options) => ({ value: options.value }),
  api: (context) => {
    const change = createChange(context)
    const reorder = createReorder(context, {
      slot: "item",
      key: "value",
      draft: "moving",
      preview: true,
      createAutoScroll: false,
      set: (value, details) => change("value", value, details),
    })
    const focus = createRovingFocus(context, { slot: "item", key: "focused" })
    return {
      reorder,
      focus,
      move: (key: string, index: number) => reorder.move(key, index),
      items: () =>
        focus.items().map(({ key, el }) => ({
          value: key,
          label: el.textContent ?? key,
        })),
    }
  },
  slots: (slot) => ({
    root: slot({
      role: "listbox",
      keys: {
        none: "The active option handles keyboard navigation and reordering.",
      },
      attrs: () => ({ "aria-roledescription": "sortable list" }),
      state: (state, { api }) => ({ order: api.reorder.order(state) }),
    }),
    item: slot<{ value: string }>({
      role: "option",
      focus: "roving",
      press: { none: "The reorder behavior handles pickup and drop." },
      props: { value: "string" },
      attrs: (state, part) => ({
        "aria-selected": String(part.api.reorder.moving(state, part.key)),
        tabindex: part.api.focus.tabIndex(state, part),
        "data-dragging": part.api.reorder.dragging(state, part.key)
          ? ""
          : undefined,
      }),
      on: {
        keydown(event, { el, api, key }) {
          if (!api.reorder.keydown(event, key) && el) {
            api.focus.keydown(event, el)
          }
        },
        pointerdown: (event, { api, key }) =>
          api.reorder.pointerdown(event, key),
      },
      bind(el, part) {
        const unbindFocus = part.api.focus.bind(el, part)
        const unbindReorder = part.api.reorder.bind(el, part)
        return () => {
          unbindFocus()
          unbindReorder()
        }
      },
    }),
  }),
  agent: { actions: ["move"], items: (api) => api.items() },
})

const reorderParts = createParts(priorityReorderPrimitive, {
  root: "div",
  item: "div",
})

function PriorityReorder({
  instructions,
  children,
  value,
  ...props
}: Omit<ReorderOptions, "value"> & {
  value: readonly string[]
  instructions: string
  children?: ReactNode
  "aria-label": string
}) {
  const id = useId()
  const stableValue = useMemo(() => [...value], [value])
  const items = new Map(
    Children.toArray(children).flatMap((child) =>
      isValidElement<{ value: string }>(child)
        ? [[child.props.value, child] as const]
        : []
    )
  )
  return (
    <>
      <p id={id} className="sr-only">
        {instructions}
      </p>
      <reorderParts.Root
        {...props}
        value={stableValue}
        aria-describedby={id}
        className="col-span-full row-start-3 grid gap-1"
      >
        {({ order }) => order.map((key) => items.get(key))}
      </reorderParts.Root>
    </>
  )
}

function PriorityItem({
  value,
  children,
}: {
  value: string
  children?: ReactNode
}) {
  return (
    <reorderParts.Item
      value={value}
      data-value={value}
      className="group relative flex min-w-0 cursor-grab touch-none items-center gap-2 border border-rule bg-paper px-2 py-2 text-sm select-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent aria-selected:border-accent aria-selected:bg-brand/15 aria-selected:ring-1 aria-selected:ring-accent data-dragging:border-dashed data-dragging:border-accent data-dragging:bg-brand/10 data-dragging:opacity-55 [&>span:first-of-type]:shrink-0 [&>span:first-of-type]:font-mono [&>span:first-of-type]:text-xs [&>span:first-of-type]:text-muted sm:px-3"
    >
      <i
        aria-hidden="true"
        className="h-3 w-1.5 shrink-0 border-x border-dotted border-muted"
      />
      {children}
      <small
        aria-hidden="true"
        className="ml-auto hidden bg-face px-1 text-[10px] text-accent group-aria-selected:inline"
      >
        Moving
      </small>
    </reorderParts.Item>
  )
}

type SeatOptions = {
  rows: number
  cols: number
  booked: readonly string[]
  value: readonly string[]
  onValueChange: (
    value: string[],
    details: ChangeDetails<"item-press" | "imperative">
  ) => void
  onFocusMove?: () => void
}

function seatId({ row, col }: GridCell) {
  return String.fromCharCode(65 + row) + (col + 1)
}

const seatGridPrimitive = definePrimitive({
  name: "seat-grid",
  options: {
    value: "value",
    onValueChange: "callback",
    rows: "number",
    cols: "number",
    booked: "value",
    onFocusMove: "callback",
  },
  controlled: ["value"],
  state: (options: SeatOptions) => ({
    value: [...options.value],
    active: null as GridCell | null,
  }),
  sync: (options) => ({ value: [...options.value] }),
  api: (context) => {
    const change = createChange(context)
    const enabled = (id: string) => !context.options().booked.includes(id)
    const ids = () => {
      const { rows, cols } = context.options()
      return Array.from({ length: rows * cols }, (_, index) =>
        seatId({ row: Math.floor(index / cols), col: index % cols })
      )
    }
    const focus = createGridFocus(context, {
      key: "active",
      rows: () => context.options().rows,
      cols: () => context.options().cols,
      disabled: (cell) => !enabled(seatId(cell)),
      onMove: () => context.options().onFocusMove?.(),
    })
    const selection = createSelection(context, {
      key: "value",
      order: ids,
      multiple: () => true,
      selectable: (id) => enabled(id) && ids().includes(id),
      set: (value, details) => change("value", value, details),
    })
    return {
      enabled,
      focus,
      selection,
      toggle: (id: string) => selection.toggle(id, { reason: "imperative" }),
      items: () =>
        ids()
          .filter(enabled)
          .map((value) => ({ value, label: value })),
    }
  },
  slots: (slot) => ({
    root: slot({
      role: "grid",
      keys: { none: "The active cell handles grid navigation." },
      attrs: () => ({ "aria-multiselectable": "true" }),
    }),
    row: slot({ role: "row" }),
    cell: slot<{ value: string; row: number; col: number }>({
      role: "gridcell",
      focus: "roving",
      props: { value: "string", row: "number", col: "number" },
      attrs: (state, { api, props, key }) => ({
        tabindex: api.focus.tabIndex(state, props),
        "aria-disabled": api.enabled(key) ? undefined : "true",
        "aria-selected": String(state.value.includes(key)),
      }),
      on: {
        keydown(event, { api, key }) {
          if (event.key === " " || event.key === "Enter") {
            event.preventDefault()
            api.selection.toggle(key, { reason: "item-press", event })
          } else {
            api.focus.keydown(event)
          }
        },
        click(event, { api, props, key }) {
          if (api.enabled(key)) {
            api.focus.focus(props, { reason: "item-press", event })
            api.selection.toggle(key, { reason: "item-press", event })
          }
        },
      },
      bind: (el, { api, props }) => api.focus.bind(el, props),
    }),
  }),
  agent: { actions: ["toggle"], items: (api) => api.items() },
})

const seatParts = createParts(seatGridPrimitive, {
  root: "div",
  row: "div",
  cell: "div",
})

export { PriorityItem, PriorityReorder, seatParts }
