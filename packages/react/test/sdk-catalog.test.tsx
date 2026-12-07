// @vitest-environment jsdom
import { createAgent } from "@ui-sdk/react/agent"
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@ui-sdk/react/collapsible"
import { Input } from "@ui-sdk/react/input"
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select"
import { Switch, SwitchThumb } from "@ui-sdk/react/switch"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import {
  compileTsxView,
  defineCatalog,
  prop,
  Ts0View,
  type CatalogComponentProps,
  type CatalogRegistry,
} from "../src/index.js"

const boolean = prop.boolean()
const text = prop.string()
const selection = prop.nullable(text)
const open = { open: boolean, onOpenChange: prop.action(boolean) }
const switchPart = { within: ["Switch"] }
const popoverPart = { children: true, within: ["Popover"] } as const
const tabsPart = { children: true, within: ["Tabs"] } as const
const selectPart = { children: true, within: ["Select"] } as const
const collapsiblePart = { children: true, within: ["Collapsible"] } as const

const schemas = {
  div: { children: true },
  Switch: {
    children: true,
    props: {
      checked: boolean,
      onCheckedChange: prop.action(boolean),
      "aria-label": text,
    },
  },
  SwitchThumb: switchPart,
  Popover: { children: true, props: open },
  PopoverTrigger: popoverPart,
  PopoverContent: popoverPart,
  Tabs: {
    children: true,
    props: { value: selection, onValueChange: prop.action(selection) },
  },
  TabsList: tabsPart,
  TabsTab: { ...tabsPart, props: { value: text } },
  TabsPanel: { ...tabsPart, props: { value: text } },
  Select: {
    children: true,
    props: {
      ...open,
      value: selection,
      onValueChange: prop.action(selection),
      query: text,
      onQueryChange: prop.action(text),
    },
  },
  SelectTrigger: { ...selectPart, props: { "aria-label": text } },
  SelectValue: selectPart,
  SelectContent: selectPart,
  SelectItem: { ...selectPart, props: { value: text } },
  Collapsible: { children: true, props: open },
  CollapsibleTrigger: collapsiblePart,
  CollapsiblePanel: collapsiblePart,
} as const
const catalog = defineCatalog({ components: schemas })
const components = {
  div: "div",
  Switch,
  SwitchThumb,
  Popover,
  PopoverTrigger,
  PopoverContent,
  Tabs,
  TabsList,
  TabsTab,
  TabsPanel,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  Collapsible,
  CollapsibleTrigger,
  CollapsiblePanel,
} satisfies CatalogRegistry<typeof catalog>

const tabs = `
  <Tabs value={state.tab} onValueChange={{ type: "tab" }}>
    <TabsList><TabsTab value="a">A</TabsTab><TabsTab value="b">B</TabsTab></TabsList>
    <TabsPanel value="a">Panel A</TabsPanel><TabsPanel value="b">Panel B</TabsPanel>
  </Tabs>
`
const source = `
export function initialState() {
  return { notify: false, details: false, tab: "a", more: false, region: "north", regionOpen: false, query: "" }
}
export function reducer(state, action) {
  if (action.type === "tab" && action.value === "b" && !state.notify) {
    return state
  }
  return { ...state, [action.type]: action.value }
}
export function View(data, state) {
  return <div>
    <Switch aria-label="Notify" checked={state.notify} onCheckedChange={{ type: "notify" }}><SwitchThumb /></Switch>
    ${tabs}
    <Collapsible open={state.more} onOpenChange={{ type: "more" }}>
      <CollapsibleTrigger>More</CollapsibleTrigger><CollapsiblePanel>Extra</CollapsiblePanel>
    </Collapsible>
    <Select value={state.region} onValueChange={{ type: "region" }}
      open={state.regionOpen} onOpenChange={{ type: "regionOpen" }}
      query={state.query} onQueryChange={{ type: "query" }}>
      <SelectTrigger aria-label="Region"><SelectValue>{state.region}</SelectValue></SelectTrigger>
      <SelectContent><SelectItem value="north">North</SelectItem><SelectItem value="south">South</SelectItem></SelectContent>
    </Select>
    <Popover open={state.details} onOpenChange={{ type: "details" }}>
      <div><><PopoverTrigger>Details</PopoverTrigger></></div>
      <PopoverContent>Body</PopoverContent>
    </Popover>
  </div>
}`

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  // jsdom does not implement layout or animation.
  Object.assign(HTMLElement.prototype, {
    showPopover: () => {},
    hidePopover: () => {},
  })
  Object.assign(Element.prototype, {
    getAnimations: () => [],
    scrollIntoView: () => {},
    checkVisibility: () => true,
  })
  Object.assign(document, {
    elementFromPoint: () => null,
    elementsFromPoint: () => [],
  })
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

function control(selector: string, label?: string): HTMLElement {
  const found = Array.from(host.querySelectorAll<HTMLElement>(selector)).find(
    (element) => label === undefined || element.textContent === label
  )
  if (found === undefined) {
    throw new Error(`Missing SDK control ${selector} ${label ?? ""}`)
  }
  return found
}

async function click(selector: string, label?: string) {
  const element = control(selector, label)
  await act(async () => element.click())
  return element
}

it("renders SDK components directly and uses the guest reducer for controlled state", async () => {
  const view = compileTsxView(source, { catalog })
  const onStateChange = vi.fn()
  const onError = vi.fn()
  await act(async () =>
    root.render(
      <Ts0View
        view={view}
        components={components}
        onStateChange={onStateChange}
        onError={onError}
      />
    )
  )

  const tabB = await click('[role="tab"]', "B")
  expect(tabB.getAttribute("aria-selected")).toBe("false")
  const notify = await click('[role="switch"][aria-label="Notify"]')
  expect(notify.getAttribute("aria-checked")).toBe("true")
  await click('[role="tab"]', "B")
  expect(tabB.getAttribute("aria-selected")).toBe("true")

  const agent = createAgent()
  const tabRoot = agent.snapshot().find((entry) => entry.component === "tabs")
  if (tabRoot === undefined) {
    throw new Error("Missing Tabs agent entry.")
  }
  let request!: ReturnType<typeof agent.act>
  await act(async () => {
    request = agent.act({
      steps: [{ ref: tabRoot.ref, action: "setValue", args: [null] }],
    })
  })
  expect((await request).ok).toBe(true)
  expect(tabB.getAttribute("aria-selected")).toBe("false")
  expect(onStateChange).toHaveBeenLastCalledWith(
    expect.objectContaining({ tab: null }),
    { type: "tab", value: null }
  )

  const more = await click("button", "More")
  expect(more.getAttribute("aria-expanded")).toBe("true")
  const select = control('[role="combobox"][aria-label="Region"]')
  await act(async () => {
    select.focus()
    select.click()
  })
  expect(select.getAttribute("aria-expanded")).toBe("true")
  await click('[role="option"]', "South")
  expect(select.getAttribute("aria-expanded")).toBe("false")
  expect(select.textContent?.toLowerCase()).toBe("south")
  const details = await click("button", "Details")
  expect(details.getAttribute("aria-expanded")).toBe("true")
  expect(control("[data-slot=popover-content]").textContent).toBe("Body")
  expect(onStateChange.mock.lastCall?.[0]).toEqual({
    notify: true,
    tab: null,
    more: true,
    region: "south",
    regionOpen: false,
    details: true,
    query: "",
  })
  expect(onError).not.toHaveBeenCalled()
})

it("reports a positioned admission error for a misplaced SDK part", async () => {
  const view = compileTsxView(
    `export const View = () => (
      <div>
        <TabsTab value="a">A</TabsTab>
      </div>
    )`,
    { catalog }
  )
  const onError = vi.fn()
  await act(async () =>
    root.render(
      <Ts0View view={view} components={components} onError={onError} />
    )
  )
  expect(onError).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      code: "MISPLACED_COMPONENT",
      span: expect.objectContaining({ line: 3, column: 9 }),
    })
  )
  expect(host.innerHTML).toBe("")
})

it("reports a rejected SDK change without dispatching it", async () => {
  const strictCatalog = defineCatalog({
    components: {
      ...schemas,
      Tabs: {
        ...schemas.Tabs,
        props: {
          value: prop.nullable(prop.enum(["a"])),
          onValueChange: prop.action(prop.nullable(prop.enum(["a"]))),
        },
      },
    },
  })
  const view = compileTsxView(source, { catalog: strictCatalog })
  const onError = vi.fn()
  const onAction = vi.fn()
  const onStateChange = vi.fn()
  await act(async () =>
    root.render(
      <Ts0View
        view={view}
        components={components}
        onError={onError}
        onAction={onAction}
        onStateChange={onStateChange}
      />
    )
  )
  const rejected = await click('[role="tab"]', "B")
  expect(rejected.getAttribute("aria-selected")).toBe("false")
  expect(onError).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ code: "INVALID_ACTION_INPUT" })
  )
  expect(onAction).not.toHaveBeenCalled()
  expect(onStateChange).not.toHaveBeenCalled()
})

it("keeps the previous SDK input value and caret when the host refuses an edit", async () => {
  const fieldCatalog = defineCatalog({
    components: {
      Field: { props: { value: text, onChange: prop.action(text) } },
    },
  })
  const fields = {
    Field({
      value,
      onChange,
    }: CatalogComponentProps<typeof fieldCatalog, "Field">) {
      return (
        <Input
          value={value}
          onValueChange={(next, details) => {
            if (onChange(next) === false) {
              details.cancel()
            }
          }}
        />
      )
    },
  } satisfies CatalogRegistry<typeof fieldCatalog>
  const view = compileTsxView(
    'export const View = () => <Field value="abcd" onChange={{type: "edit"}} />',
    { catalog: fieldCatalog }
  )
  const onAction = vi.fn(() => false)
  await act(() =>
    root.render(<Ts0View view={view} components={fields} onAction={onAction} />)
  )
  const input = host.querySelector("input")!
  input.focus()
  await act(() => {
    input.setRangeText("X", 1, 1, "end")
    input.dispatchEvent(new InputEvent("input", { bubbles: true, data: "X" }))
  })

  expect(onAction).toHaveBeenCalledExactlyOnceWith(
    { type: "edit", value: "aXbcd" },
    expect.objectContaining({ prop: "onChange" })
  )
  expect(input.value).toBe("abcd")
  expect([input.selectionStart, input.selectionEnd]).toEqual([1, 1])
})
