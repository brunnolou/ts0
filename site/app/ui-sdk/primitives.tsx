"use client"

import {
  createChange,
  createReorder,
  createRovingFocus,
  definePrimitive,
  type ChangeDetails,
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
      data-pinned={value === "urgent" ? "" : undefined}
      className="group relative flex min-w-0 cursor-grab touch-none items-center gap-2 border border-rule bg-paper px-2 py-2 text-sm select-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent aria-selected:border-accent aria-selected:bg-brand/15 aria-selected:ring-1 aria-selected:ring-accent data-pinned:cursor-default data-pinned:opacity-60 data-dragging:border-dashed data-dragging:border-accent data-dragging:bg-brand/10 data-dragging:opacity-55 [&>span:first-of-type]:shrink-0 [&>span:first-of-type]:font-mono [&>span:first-of-type]:text-xs [&>span:first-of-type]:text-muted sm:px-3"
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

export { PriorityItem, PriorityReorder }
