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

const text = prop.string()
const selection = prop.nullable(text)
const checked = prop.boolean()
const value = prop.number()

// Reusable controls accept prop.string(); reserve prop.enum() for closed UI
// variants or dedicated domain components.
const catalog = defineCatalog({
  components: {
    Tabs: { children: true, props: {
      value: selection, onValueChange: prop.action(selection),
    } },
    Select: { children: true, props: {
      items: prop.array(text),
      value: selection, onValueChange: prop.action(selection),
      open: checked, onOpenChange: prop.action(checked),
    } },
    Canary: { props: { value, onValueChange: prop.action(value) } },
    Approval: { props: { checked, onCheckedChange: prop.action(checked) } },
    TabsList: { children: true, within: ["Tabs"], props: { "aria-label": text } },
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
  priorityHost,
  prioritySource,
  releaseHost,
  releaseSource,
  catalogGuest,
  catalogHost,
  demoHost,
  parity,
  primitiveGuest,
  primitiveHost,
  strictTest,
}
