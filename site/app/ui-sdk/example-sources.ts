const rating = `import {
  createChange, createParts, createRovingFocus, css, definePrimitive
} from "@ts0/ui-sdk/guest"

const values = ["1", "2", "3", "4", "5"]

export const rating = () => definePrimitive({
  name: "star-rating",
  options: { value: "number", defaultValue: "number", onValueChange: "callback" },
  controlled: ["value"],
  state: options => ({ value: options.value ?? options.defaultValue ?? 1 }),
  api: context => {
    const change = createChange(context)
    const roving = createRovingFocus(context, {
      slot: "star",
      orientation: "both",
      loop: true,
      remember: false,
      preferred: item => Number(item.key) === context.store.get().value,
      claims: (state, item) => Number(item.key) === state.value,
    })
    return {
      roving,
      rate: value => Number.isInteger(value) && value >= 1 && value <= 5 &&
        change("value", value, { reason: "item-press" }),
      navigateTo: value => change("value", value, { reason: "list-navigation" }),
      choices: () => values.map(value => ({ value, label: value + " stars" })),
    }
  },
  slots: slot => ({
    root: slot({ attrs: () => ({
      role: "radiogroup",
      "aria-label": "Rating",
      style: css({ "--star-size": "20px" }),
    }) }),
    star: slot({
      props: { value: "string" },
      attrs: (state, { key }) => ({
        role: "radio",
        "aria-label": key + (key === "1" ? " star" : " stars"),
        "aria-checked": String(Number(key) === state.value),
        "data-filled": Number(key) <= state.value ? "" : undefined,
      }),
      press: ({ key, api }) => api.rate(Number(key)),
      navigate: (moved, { api }) => api.navigateTo(Number(moved.key)),
    }),
  }),
  agent: { actions: ["rate"], items: api => api.choices() },
})

export const initialState = () => ({ saved: false })
export const reducer = (state, action) =>
  action.type === "save" ? { saved: true } : state

export function View(data, state) {
  const Rating = createParts(rating, { root: "div", star: "button" })
  return <Tabs defaultValue="review">
    <TabsList aria-label="Review tabs">
      <TabsTab value="review">Review</TabsTab>
      <TabsTab value="notes">Notes</TabsTab>
    </TabsList>
    <TabsPanel value="review" keepMounted>
      <Rating.Root defaultValue={1}>
        {values.map(value =>
          <Rating.Star key={value} value={value}>★</Rating.Star>
        )}
      </Rating.Root>
      <Button disabled={state.saved} onClick={{ type: "save" }}>
        {state.saved ? "Review saved" : "Save review"}
      </Button>
    </TabsPanel>
    <TabsPanel value="notes">The review and this panel share the host Tabs catalog.</TabsPanel>
  </Tabs>
}`

const seats = `import { createGridFocus, createParts, createSelection, definePrimitive } from "@ts0/ui-sdk/guest"

const values = ["A1", "A2", "A3", "B1", "B2", "B3"]
const available = value => values.includes(value) && value !== "A2"

export const seats = () => definePrimitive({
  name: "seat-grid",
  options: { value: "list", onValueChange: "callback" },
  controlled: ["value"],
  state: options => ({ value: options.value ?? [], order: values }),
  api: context => {
    const grid = createGridFocus(context, {
      slot: "cell", rows: 2, cols: 3,
      disabled: (state, cell) => cell.row === 0 && cell.col === 1,
    })
    const selection = createSelection(context, {
      key: "value", order: "order", multiple: true,
      selectable: (state, key) => available(key),
      accept: (state, next) => next.length <= 2,
    })
    return {
      grid,
      selection,
      toggle: key => selection.toggle(key, { reason: "item-press" }),
      choices: () => values.filter(available).map(value => ({ value, label: value })),
    }
  },
  slots: slot => ({
    root: slot({ attrs: () => ({
      role: "grid", "aria-label": "Seats",
      "aria-multiselectable": "true", "aria-rowcount": "2", "aria-colcount": "3",
    }) }),
    row: slot({ props: { value: "string" }, attrs: () => ({ role: "row" }) }),
    cell: slot({
      props: { value: "string", row: "number", col: "number" },
      keys: [" ", "Enter"],
      attrs: (state, { key }) => ({
        role: "gridcell",
        "aria-label": key,
        "aria-disabled": String(!available(key)),
        "aria-selected": String(state.value.includes(key)),
      }),
      press: ({ key, api }) => api.toggle(key),
      on: { keydown: (event, { key, api }) => api.toggle(key) },
    }),
  }),
  agent: { actions: ["toggle"], items: api => api.choices() },
})

export function View() {
  const Seats = createParts(seats, { root: "div", row: "div", cell: "div" })
  return <Seats.Root>
    {["A", "B"].map((letter, row) =>
      <Seats.Row key={letter} value={letter}>
        {[0, 1, 2].map(col => {
          const value = letter + String(col + 1)
          return <Seats.Cell key={value} value={value} row={row} col={col}>{value}</Seats.Cell>
        })}
      </Seats.Row>
    )}
  </Seats.Root>
}`

const priorities = `import { createParts, createReorder, createRovingFocus, css, definePrimitive } from "@ts0/ui-sdk/guest"

const values = ["P0", "P1", "P2"]

export const priorities = () => definePrimitive({
  name: "priority-reorder",
  options: { value: "list", onValueChange: "callback" },
  controlled: ["value"],
  state: options => ({ value: options.value ?? values }),
  api: context => {
    const reorder = createReorder(context, {
      slot: "item", key: "value", preview: true,
      disabled: (state, item) => item.key === "P0",
      accept: (state, next) => next[0] === "P0",
    })
    const roving = createRovingFocus(context, { slot: "item", orientation: "vertical" })
    return {
      reorder,
      roving,
      move: (key, index) => reorder.move(key, index),
      choices: () => context.store.get().value.map(value => ({ value, label: value })),
    }
  },
  slots: slot => ({
    root: slot({ attrs: () => ({ role: "listbox", "aria-label": "Priority" }) }),
    item: slot({
      props: { value: "string" },
      attrs: (state, { key }) => ({
        role: "option",
        "aria-selected": String(state.reorderDraft?.key === key),
        "data-dragging": state.reorderDraft?.pointer && state.reorderDraft.key === key ? "" : undefined,
        "data-pinned": key === "P0" ? "" : undefined,
        style: css({ "--priority-order": (state.reorderDraft?.order ?? state.value).indexOf(key) }),
      }),
    }),
  }),
  agent: { actions: ["move"], items: api => api.choices() },
})

export const initialState = () => ({ value: values })
export const reducer = (state, action) =>
  action.type === "reorder" ? { value: action.value } : state

export function View(data, state) {
  const Priority = createParts(priorities, { root: "div", item: "div" })
  return <Priority.Root value={state.value} onValueChange={{ type: "reorder" }}>
    {state.value.map(value => <Priority.Item key={value} value={value}>{value}</Priority.Item>)}
  </Priority.Root>
}`

const rollout = `import { createParts, createRovingFocus, definePrimitive } from "@ts0/ui-sdk/guest"

const steps = ["Draft", "Review", "Production"]

export const rollout = () => definePrimitive({
  name: "rollout-stepper",
  state: () => ({ step: "Draft", approved: false }),
  api: context => {
    const roving = createRovingFocus(context, {
      slot: "step", orientation: "horizontal",
    })
    return {
      roving,
      goTo: key => {
        const state = context.store.get()
        const index = steps.indexOf(key)
        if (index < 0 || index > steps.indexOf(state.step) + 1 ||
          (key === "Production" && !state.approved)) {
          return false
        }
        context.store.set({ step: key, approved: key !== "Draft" && state.approved })
        return true
      },
      approve: () => {
        if (context.store.get().step !== "Review") {
          return false
        }
        context.store.set({ approved: true })
        return true
      },
      choices: () => steps.map(value => ({ value, label: value })),
    }
  },
  slots: slot => ({
    root: slot({ attrs: () => ({ role: "group", "aria-label": "Rollout" }) }),
    steps: slot({ attrs: () => ({ "data-rollout-steps": "" }) }),
    step: slot({
      props: { value: "string" },
      attrs: (state, { key }) => ({
        "data-rollout-step": "",
        "aria-current": state.step === key ? "step" : undefined,
      }),
      press: ({ key, api }) => api.goTo(key),
    }),
    approval: slot({
      attrs: state => ({
        "data-rollout-approval": "",
        "aria-pressed": String(state.approved),
        "aria-disabled": String(state.step !== "Review" || state.approved),
      }),
      press: ({ api }) => api.approve(),
    }),
  }),
  agent: { actions: ["goTo", "approve"], items: api => api.choices() },
})

export function View() {
  const Rollout = createParts(rollout, {
    root: "div", steps: "div", step: "button", approval: "button",
  })
  return <Rollout.Root>
    <Rollout.Steps>
      {steps.map(step => <Rollout.Step key={step} value={step}>{step}</Rollout.Step>)}
    </Rollout.Steps>
    <Rollout.Approval>Approve rollout</Rollout.Approval>
  </Rollout.Root>
}
`

export { priorities, rating, rollout, seats }
