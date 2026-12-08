"use client"

import {
  defineCatalog,
  prop,
  type CatalogComponentProps,
  type CatalogRegistry,
} from "@ts0/react"
import { Button } from "@ui-sdk/react/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select"
import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
} from "@ui-sdk/react/slider"
import { Switch, SwitchThumb } from "@ui-sdk/react/switch"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"
import { createContext, useContext, type ReactNode } from "react"
import { useCommittedChange } from "./guest-view"
import { PriorityItem, PriorityReorder, seatParts } from "./primitives"

const text = prop.string()
const bool = prop.boolean()
const number = prop.number()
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

const priorities = prop.enum(["urgent", "tests", "docs"])
const order = prop.array(priorities)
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
      props: { value: priorities },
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

const releaseData = { environments: ["staging", "production"] } as const
const tab = prop.nullable(prop.enum(["configure", "review"]))
const environment = prop.enum(releaseData.environments)
const optionalEnvironment = prop.nullable(environment)
const tabsPart = { ...children, within: ["Tabs"] } as const
const selectPart = { ...children, within: ["Select"] } as const
const releaseCatalog = defineCatalog({
  components: {
    Configurator: children,
    Tabs: {
      ...children,
      props: { value: tab, onValueChange: prop.action(tab) },
    },
    TabsList: { ...tabsPart, props: label },
    TabsTab: { ...tabsPart, props: { value: text } },
    TabsPanel: { ...tabsPart, props: { value: text } },
    Select: {
      ...children,
      props: {
        items: prop.array(environment),
        value: optionalEnvironment,
        open: bool,
        onValueChange: prop.action(optionalEnvironment),
        onOpenChange: prop.action(bool),
      },
    },
    SelectLabel: selectPart,
    SelectTrigger: selectPart,
    SelectValue: selectPart,
    SelectContent: selectPart,
    SelectItem: { ...selectPart, props: { value: environment } },
    Canary: { props: { value: number, onValueChange: prop.action(number) } },
    Approval: { props: { checked: bool, onCheckedChange: prop.action(bool) } },
    Risk: {
      props: { risk: prop.enum(["Low", "Medium", "High"]), blocked: bool },
    },
    UndoButton: button,
    ResetButton: { ...children, props: { onPress: prop.action() } },
    p: children,
  },
})

type ConfiguratorProps<K extends "Canary" | "Approval"> = CatalogComponentProps<
  typeof releaseCatalog,
  K
>

function Canary({ value, onValueChange }: ConfiguratorProps<"Canary">) {
  const change = useCommittedChange("canary", onValueChange)
  return (
    <Slider
      value={value}
      min={10}
      max={100}
      step={5}
      onValueChange={(next, details) => {
        if (typeof next === "number") {
          change(next, details)
        } else {
          details.cancel()
        }
      }}
    >
      <p className="mb-1 text-xs font-medium text-muted">
        Canary rollout{" "}
        <strong className="ml-1 font-mono text-ink">{value}%</strong>
      </p>
      <SliderControl className="w-full">
        <SliderTrack className="min-w-0">
          <SliderIndicator />
          <SliderThumb aria-label="Canary rollout" />
        </SliderTrack>
      </SliderControl>
    </Slider>
  )
}

function Approval({ checked, onCheckedChange }: ConfiguratorProps<"Approval">) {
  const change = useCommittedChange("approved", onCheckedChange)
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <Switch
        aria-label="Approval signed"
        checked={checked}
        onCheckedChange={change}
      >
        <SwitchThumb />
      </Switch>
      <span aria-hidden="true">Approval signed</span>
    </div>
  )
}

const releaseComponents = {
  Configurator: ({ children }) => <div className="grid gap-3">{children}</div>,
  Tabs: ({ onValueChange, ...props }) => (
    <Tabs
      {...props}
      activation="manual"
      onValueChange={useCommittedChange("tab", onValueChange)}
    />
  ),
  TabsList: (props) => (
    <TabsList {...props} className="mb-3 w-fit max-w-full" />
  ),
  TabsTab,
  TabsPanel: (props) => (
    <TabsPanel
      {...props}
      className="space-y-3 data-[value=configure]:sm:[&>div:first-child]:max-w-xs"
    />
  ),
  Select: ({ items, onValueChange, onOpenChange, ...props }) => (
    <Select
      {...props}
      items={[...items]}
      onValueChange={useCommittedChange("environment", onValueChange)}
      onOpenChange={useCommittedChange("environmentOpen", onOpenChange)}
    />
  ),
  SelectLabel,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  Canary,
  Approval,
  Risk: ({ risk, blocked }) => (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      <span className="border border-rule bg-paper px-2 py-1">
        Risk{" "}
        <strong className={blocked ? "text-accent" : "text-ink"}>{risk}</strong>
      </span>
      {blocked && (
        <span className="text-muted">
          Review requires approval above 50% in production.
        </span>
      )}
    </div>
  ),
  UndoButton: ActionButton,
  ResetButton: ActionButton,
  p: "p",
} satisfies CatalogRegistry<typeof releaseCatalog>

const seatData = {
  rows: [
    ["A1", "A2", "A3"],
    ["B1", "B2", "B3"],
  ],
  booked: ["A2"],
  prices: { A1: 30, A2: 0, A3: 25, B1: 20, B2: 20, B3: 15 },
}
const seat = prop.enum(["A1", "A2", "A3", "B1", "B2", "B3"])
const seats = prop.array(seat)
const seatCatalog = defineCatalog({
  components: {
    SeatPanel: children,
    SeatGrid: {
      ...children,
      props: {
        ...label,
        rows: number,
        cols: number,
        booked: seats,
        value: seats,
        onValueChange: prop.action(seats),
      },
    },
    SeatRow: { ...children, within: ["SeatGrid"] },
    SeatCell: {
      ...children,
      within: ["SeatRow"],
      props: { ...label, row: number, col: number, value: seat },
    },
    SeatTotal: { props: { total: number, count: number } },
    strong: children,
  },
})

const SeatFocus = createContext<() => void>(() => {})
const seatComponents = {
  SeatPanel: ({ children }) => (
    <div className="grid max-w-md gap-3">{children}</div>
  ),
  SeatGrid: ({ onValueChange, ...props }) => (
    <seatParts.Root
      {...props}
      onFocusMove={useContext(SeatFocus)}
      onValueChange={useCommittedChange("selected", onValueChange)}
      className="grid gap-1.5"
    />
  ),
  SeatRow: (props) => (
    <seatParts.Row {...props} className="grid grid-cols-3 gap-1.5" />
  ),
  SeatCell: (props) => (
    <seatParts.Cell
      {...props}
      className="min-w-0 cursor-pointer border border-rule bg-paper px-1 py-2 text-center text-xs wrap-anywhere focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent aria-disabled:cursor-default aria-disabled:bg-shade aria-disabled:text-muted aria-selected:border-accent aria-selected:bg-brand aria-selected:text-brand-ink [&>strong]:block sm:px-2"
    />
  ),
  SeatTotal: ({ total, count }) => (
    <div
      className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm"
      role="status"
    >
      <strong>Total: ${total}</strong>
      <span className="text-muted">{count}/2 selected · Max 2 seats</span>
    </div>
  ),
  strong: "strong",
} satisfies CatalogRegistry<typeof seatCatalog>

export {
  buttonClass,
  priorityCatalog,
  priorityComponents,
  priorityData,
  releaseCatalog,
  releaseComponents,
  releaseData,
  seatCatalog,
  seatComponents,
  seatData,
  SeatFocus,
}
