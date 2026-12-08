const prioritySource = `const priorities = { urgent: "P0 · pinned", tests: "P1", docs: "P2" }

export function initialState() {
  return { order: ["urgent", "tests", "docs"], history: [] }
}

export function reducer(state, action) {
  if (action.type === "undo" && state.history.length > 0) {
    const last = state.history.length - 1
    return {
      order: state.history[last],
      history: state.history.slice(0, last),
    }
  }
  if (
    action.type !== "reorder" ||
    action.value[0] !== "urgent" ||
    action.value.length !== state.order.length ||
    !state.order.every((key) => action.value.includes(key)) ||
    state.order.every((key, index) => key === action.value[index])
  ) {
    return state
  }
  return {
    order: action.value,
    history: [...state.history.slice(-9), state.order],
  }
}

export function View(data, state) {
  return (
    <QueuePanel>
      <UndoButton
        disabled={state.history.length === 0}
        onPress={{ type: "undo" }}
      >
        Undo
      </UndoButton>
      <Reorder
        aria-label="Priority queue"
        instructions="Space to pick up or drop. Arrow keys to move. Escape to cancel."
        value={state.order}
        onValueChange={{ type: "reorder" }}
      >
        {state.order.map((key) => (
          <ReorderItem key={key} value={key}>
            <span>{priorities[key]}</span> {data.labels[key]}
          </ReorderItem>
        ))}
      </Reorder>
    </QueuePanel>
  )
}`

const releaseSource = `export function initialState() {
  return withRisk({
    tab: "configure", environment: "production", canary: 75,
    approved: false, environmentOpen: false, history: [],
  })
}

function reviewBlocked(state) {
  return state.environment === "production" && state.canary > 50 && !state.approved
}

function withRisk(state) {
  const risk = reviewBlocked(state) ? "High" : state.environment === "production" ? "Medium" : "Low"
  return { ...state, risk }
}

export function reducer(state, action) {
  if (action.type === "reset") {
    return initialState()
  }
  if (action.type === "undo") {
    const last = state.history.length - 1
    return last < 0 ? state : {
      ...state.history[last], environmentOpen: false,
      history: state.history.slice(0, last),
    }
  }
  if (action.type === "environmentOpen") {
    return { ...state, environmentOpen: action.value }
  }
  if (action.type === "tab" && action.value === "review" && reviewBlocked(state)) {
    return state
  }
  if (
    (action.type !== "tab" && action.type !== "environment" &&
      action.type !== "canary" && action.type !== "approved") ||
    action.value === null || state[action.type] === action.value
  ) {
    return state
  }
  const { history, ...prior } = state
  return withRisk({
    ...state, [action.type]: action.value,
    history: [...history.slice(-9), prior],
  })
}

export function View(data, state) {
  const blocked = reviewBlocked(state)
  return (
    <Configurator>
      <Tabs value={state.tab} onValueChange={{ type: "tab" }}>
        <TabsList aria-label="Release configurator">
          <TabsTab value="configure">Configure</TabsTab>
          <TabsTab value="review">Review</TabsTab>
        </TabsList>
        <TabsPanel value="configure">
          <Select items={data.environments} value={state.environment}
            open={state.environmentOpen}
            onValueChange={{ type: "environment" }}
            onOpenChange={{ type: "environmentOpen" }}>
            <SelectLabel>Target environment</SelectLabel>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {data.environments.map((environment) => (
                <SelectItem key={environment} value={environment}>{environment}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Canary value={state.canary} onValueChange={{ type: "canary" }} />
          <Approval checked={state.approved} onCheckedChange={{ type: "approved" }} />
          <Risk risk={state.risk} blocked={blocked} />
        </TabsPanel>
        <TabsPanel value="review">
          <p>Deploy to {state.environment} at {state.canary}% canary.</p>
          <ResetButton onPress={{ type: "reset" }}>Reset to defaults</ResetButton>
        </TabsPanel>
      </Tabs>
      <UndoButton disabled={state.history.length === 0} onPress={{ type: "undo" }}>Undo</UndoButton>
    </Configurator>
  )
}`

const seatSource = `export const initialState = () => ({ selected: [] })

export function reducer(state, action) {
  if (action.type !== "select" || action.value.length > 2 || action.value.includes("A2")) {
    return state
  }
  return { selected: action.value }
}

export function View(data, state) {
  const total = state.selected.reduce((sum, id) => sum + data.prices[id], 0)
  return (
    <SeatPanel>
      <SeatGrid aria-label="Seat picker" rows={data.rows.length} cols={data.rows[0].length}
        booked={data.booked} value={state.selected} onValueChange={{ type: "select" }}>
        {data.rows.map((row, y) => (
          <SeatRow key={row[0]}>
            {row.map((id, x) => (
              <SeatCell key={id} value={id} row={y} col={x}
                aria-label={data.booked.includes(id) ? id + " Booked" : id + " $" + data.prices[id]}>
                <strong>{id}</strong> {data.booked.includes(id) ? "Booked" : "$" + data.prices[id]}
              </SeatCell>
            ))}
          </SeatRow>
        ))}
      </SeatGrid>
      <SeatTotal total={total} count={state.selected.length} />
    </SeatPanel>
  )
}`

const priorityHost = `const priorityReorderPrimitive = definePrimitive({
  name: "priority-reorder",
  options: { value: "value", onValueChange: "callback" },
  controlled: ["value"],
  state: (options) => ({
    value: [...options.value], moving: null, focused: null,
  }),
  sync: (options) => ({ value: [...options.value] }),
  api: (context) => {
    const change = createChange(context)
    const reorder = createReorder(context, {
      slot: "item", key: "value", draft: "moving", preview: true,
      set: (value, details) => change("value", value, details),
    })
    const focus = createRovingFocus(context, {
      slot: "item", key: "focused",
    })
    return { reorder, focus }
  },
  // Item slots bind keyboard and pointer events to both behaviors.
})
const { Root, Item } = createParts(priorityReorderPrimitive, {
  root: "div", item: "div",
})
const view = compileTsxView(source, { catalog })`

const releaseHost = `import { defineCatalog, prop } from "@ts0/react"
import { Select } from "@ui-sdk/react/select"
import { Tabs } from "@ui-sdk/react/tabs"

const label = prop.string()
const tab = prop.nullable(prop.enum(["configure", "review"]))
const environment = prop.nullable(prop.enum(["staging", "production"]))
const checked = prop.boolean()
const value = prop.number()

// The full catalog also scopes each Select and Tabs part with within.
const catalog = defineCatalog({
  components: {
    Tabs: { children: true, props: {
      value: tab, onValueChange: prop.action(tab),
    } },
    Select: { children: true, props: {
      items: prop.array(prop.enum(["staging", "production"])),
      value: environment, onValueChange: prop.action(environment),
      open: checked, onOpenChange: prop.action(checked),
    } },
    Canary: { props: { value, onValueChange: prop.action(value) } },
    Approval: { props: { checked, onCheckedChange: prop.action(checked) } },
    TabsList: { children: true, within: ["Tabs"], props: { "aria-label": label } },
  },
})

function CatalogSelect({ items, ...props }) {
  // Catalog arrays are frozen; this SDK prop expects a mutable array.
  return <Select {...props} items={[...items]} />
}

function CatalogTabs({ onValueChange, ...props }) {
  const change = useCommittedChange("tab", onValueChange)
  return <Tabs {...props} onValueChange={change} />
}

function useCommittedChange(field, dispatch) {
  const committed = useContext(CommittedState)
  return (value, details) => {
    // The host updates this ref synchronously in Ts0View.onStateChange.
    if (!dispatch(value) || committed.current[field] !== value) {
      details.cancel()
    }
  }
}`

const seatHost = `import {
  createChange, createGridFocus, createSelection, definePrimitive,
  type ChangeDetails, type GridCell,
} from "@ui-sdk/core"
import { createParts } from "@ui-sdk/react/primitive"

type Options = {
  rows: number
  cols: number
  booked: readonly string[]
  value: readonly string[]
  onValueChange: (
    value: string[], details: ChangeDetails<"item-press" | "imperative">
  ) => void
}

const seatId = ({ row, col }: GridCell) =>
  String.fromCharCode(65 + row) + (col + 1)

const seatGridPrimitive = definePrimitive({
  name: "seat-grid",
  options: {
    value: "value", onValueChange: "callback",
    rows: "number", cols: "number", booked: "value",
  },
  controlled: ["value"],
  state: (options: Options) => ({
    value: [...options.value], active: null as GridCell | null,
  }),
  sync: (options) => ({ value: [...options.value] }),
  api: (context) => {
    const change = createChange(context)
    const enabled = (id: string) => !context.options().booked.includes(id)
    const ids = () => {
      const { rows, cols } = context.options()
      return Array.from({ length: rows * cols }, (_, i) =>
        seatId({ row: Math.floor(i / cols), col: i % cols })
      )
    }
    const focus = createGridFocus(context, {
      key: "active",
      rows: () => context.options().rows, cols: () => context.options().cols,
      disabled: (cell) => !enabled(seatId(cell)),
    })
    const selection = createSelection(context, {
      key: "value", order: ids, multiple: () => true,
      selectable: (id) => enabled(id) && ids().includes(id),
      set: (value, details) => change("value", value, details),
    })
    return {
      enabled, focus, selection,
      toggle: (id: string) => selection.toggle(id, { reason: "imperative" }),
      items: () => ids().filter(enabled).map((value) => ({ value, label: value })),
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
      role: "gridcell", focus: "roving",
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
const { Root, Row, Cell } = createParts(seatGridPrimitive, {
  root: "div", row: "div", cell: "div",
})`

const testHost = `// @vitest-environment jsdom
import { act } from "react"
import { createAgent } from "@ui-sdk/react/agent"
import { expect, it, vi } from "vitest"

it("moves focus without changing the guest selection", async () => {
  vi.stubGlobal("__UI_SDK_STRICT__", true)
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  })
  // jsdom provides the DOM without layout or the browser's top layer.
  HTMLElement.prototype.showPopover = () => {}
  HTMLElement.prototype.hidePopover = () => {}
  Element.prototype.scrollIntoView = () => {}

  const agent = createAgent()
  // mountSeatPicker renders the catalog and records guest reducer calls.
  const { cell, reducerCalls } = await mountSeatPicker()
  await act(async () => {
    cell("A1").focus()
    cell("A1").dispatchEvent(new KeyboardEvent("keydown", {
      key: "ArrowRight", bubbles: true, cancelable: true,
    }))
  })
  expect(document.activeElement).toBe(cell("A3"))
  expect(reducerCalls).not.toHaveBeenCalled()

  expect(agent.snapshot()).toEqual(expect.arrayContaining([
    expect.objectContaining({ label: "Seat picker", actions: ["toggle"] }),
  ]))
  await act(async () => {
    await agent.act({ steps: [
      { ref: "Seat picker", action: "toggle", args: ["A3"] },
    ] })
  })
  expect(cell("A3").getAttribute("aria-selected")).toBe("true")
})`

export {
  priorityHost,
  prioritySource,
  releaseHost,
  releaseSource,
  seatHost,
  seatSource,
  testHost,
}

const catalogHost = `import { compileUiSdkView, createUiSdkCatalog } from "@ts0/ui-sdk"
import { Ts0View } from "@ts0/react"
import { Tabs, Button } from "./ui"

const ui = createUiSdkCatalog({ components: { Tabs, Button } })
const compiled = compileUiSdkView(source, { ui })
const preview = <Ts0View {...compiled} />`

const catalogGuest = `export const View = () => (
  <Tabs defaultValue="preview">
    <TabsList aria-label="View"><TabsTab value="preview">Preview</TabsTab></TabsList>
    <TabsPanel value="preview"><Button>Run</Button></TabsPanel>
  </Tabs>
)`

const primitiveGuest = `import { createParts, definePrimitive } from "@ts0/ui-sdk/guest"

export const rating = () => definePrimitive({
  name: "rating",
  state: () => ({ value: 1 }),
  api: ({ store }) => ({ rate: value => store.set({ value }) }),
  slots: slot => ({
    root: slot({ attrs: state => ({ "aria-label": "Rating: " + state.value }) }),
    star: slot({ press: ({ api }) => api.rate(2) }),
  }),
})

export function View() {
  const Rating = createParts(rating, { root: "div", star: "button" })
  return <Rating.Root><Rating.Star>Rate 2</Rating.Star></Rating.Root>
}`

const primitiveHost = `const compiled = compileUiSdkView(source, { ui, limits })
const preview = <Ts0View {...compiled} />`

const demoHost = `import { compileUiSdkView, createUiSdkCatalog } from "@ts0/ui-sdk"
import { Ts0View } from "@ts0/react"
import { createAgent } from "@ui-sdk/react/agent"

const agent = createAgent()
const ui = createUiSdkCatalog({
  allow: ["Tabs", "TabsList", "TabsTab", "TabsPanel", "Button"],
})
const limits = { maxFuel: 100_000, maxMemory: 65_536 }
const compiled = compileUiSdkView(source, { ui, limits })
const preview = <Ts0View {...compiled} />`

const strictTest = `// vitest.setup.ts
declare global {
  var __UI_SDK_STRICT__: boolean | undefined
}
globalThis.__UI_SDK_STRICT__ = true

export {}`

const parity = `$ pnpm check:ui-sdk-parity
54 families · 360 catalog parts · 6 excluded parts`

export {
  catalogGuest,
  catalogHost,
  demoHost,
  parity,
  primitiveGuest,
  primitiveHost,
  strictTest,
}
