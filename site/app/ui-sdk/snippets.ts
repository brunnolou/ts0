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
  catalogGuest,
  catalogHost,
  demoHost,
  parity,
  primitiveGuest,
  primitiveHost,
  strictTest,
}
