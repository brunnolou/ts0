"use client"

import { defineCatalog, prop, type CatalogRegistry } from "@ts0/react"
import { Button } from "@ui-sdk/react/button"
import { type ReactNode } from "react"
import { useCommittedChange } from "./guest-view"
import { PriorityItem, PriorityReorder } from "./primitives"

const text = prop.string()
const bool = prop.boolean()
const label = { "aria-label": text }
const children = { children: true } as const
const button = {
  ...children,
  props: { disabled: bool, onPress: prop.action() },
}
const buttonClass =
  "w-fit border border-rule bg-paper px-3 py-1.5 text-sm font-medium hover:border-accent focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"

function ActionButton({
  children,
  disabled,
  onPress,
}: {
  children?: ReactNode
  disabled?: boolean
  onPress: () => boolean
}) {
  return (
    <Button
      className={buttonClass}
      disabled={disabled}
      onClick={() => onPress()}
    >
      {children}
    </Button>
  )
}

const order = prop.array(text)
const priorityData = {
  labels: {
    urgent: "Restore checkout webhook",
    tests: "Stabilize browser smoke",
    docs: "Publish release notes",
  },
}
const priorityCatalog = defineCatalog({
  components: {
    QueuePanel: children,
    Reorder: {
      ...children,
      props: {
        ...label,
        instructions: text,
        value: order,
        onValueChange: prop.action(order),
      },
    },
    ReorderItem: {
      ...children,
      within: ["Reorder"],
      props: { value: text },
    },
    UndoButton: button,
    span: children,
  },
})

const priorityComponents = {
  QueuePanel: ({ children }) => (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-3">
      <h5 className="text-sm font-semibold">Priority queue</h5>
      {children}
      <p className="col-span-full row-start-2 text-xs leading-relaxed text-muted">
        Drag a row, or focus one and press Space, Arrow keys, then Space. Moving
        P0 out of slot 1 is refused by the guest reducer.
      </p>
    </div>
  ),
  Reorder: ({ onValueChange, ...props }) => (
    <PriorityReorder
      {...props}
      onValueChange={useCommittedChange("order", onValueChange)}
    />
  ),
  ReorderItem: PriorityItem,
  UndoButton: ActionButton,
  span: "span",
} satisfies CatalogRegistry<typeof priorityCatalog>

export { priorityCatalog, priorityComponents, priorityData }
