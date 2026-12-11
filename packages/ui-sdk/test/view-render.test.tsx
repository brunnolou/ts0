// @vitest-environment jsdom
import { Ts0View } from "@ts0/react"
import { createAgent, type AgentStep } from "@ui-sdk/react/agent"
import {
  createToaster,
  ToastRegion,
  type ToastRegionProps,
} from "@ui-sdk/react/toast"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { compileUiSdkView, createUiSdkCatalog } from "../src/index.js"
import { priorities, rating, ratingView, seats } from "./guest-fixtures.js"

let host: HTMLElement
let root: Root
let warnings: ReturnType<typeof vi.spyOn>
let errors: ReturnType<typeof vi.spyOn>
const agent = createAgent()

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal("__UI_SDK_STRICT__", true)
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  Object.defineProperties(Element.prototype, {
    getAnimations: { configurable: true, value: () => [] },
    scrollIntoView: { configurable: true, value: () => {} },
    checkVisibility: { configurable: true, value: () => true },
  })
  host = document.createElement("main")
  document.body.append(host)
  root = createRoot(host)
  warnings = vi.spyOn(console, "warn")
  errors = vi.spyOn(console, "error")
})

afterEach(async () => {
  try {
    await act(async () => root.unmount())
    expect(warnings).not.toHaveBeenCalled()
    expect(errors).not.toHaveBeenCalled()
  } finally {
    host.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

function find(role: string, label?: string) {
  const element = Array.from(
    host.querySelectorAll<HTMLElement>(`[role="${role}"]`)
  ).find(
    (el) =>
      label === undefined ||
      el.textContent === label ||
      el.getAttribute("aria-label") === label
  )
  if (!element) {
    throw new Error(`Missing role ${role} ${label ?? ""}`)
  }
  return element
}

function star(value: number) {
  return find("radio", String(value))
}

function seat(value: string) {
  return find("gridcell", value)
}

async function press(el: HTMLElement, key: string) {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
  })
  await act(async () => el.dispatchEvent(event))
  return event.defaultPrevented
}

async function step(step: AgentStep) {
  let request!: ReturnType<typeof agent.act>
  await act(async () => {
    request = agent.act({ steps: [step] })
  })
  return request
}

it("renders semantic createParts tags", async () => {
  const compiled = compileUiSdkView(`
    import { createParts, definePrimitive } from "@ts0/ui-sdk/guest"
    export const layout = () => definePrimitive({
      name: "test-layout",
      state: () => ({}),
      api: () => ({}),
      slots: slot => ({
        root: slot({}), nav: slot({}), header: slot({}), label: slot({}),
        list: slot({}), item: slot({}), table: slot({}), body: slot({}),
        row: slot({}), cell: slot({}), rule: slot({}),
      }),
    })
    export function View() {
      const Layout = createParts(layout, {
        root: "section", nav: "nav", header: "header", label: "label",
        list: "ul", item: "li", table: "table", body: "tbody",
        row: "tr", cell: "td", rule: "hr"
      })
      return <Layout.Root>
        <Layout.Nav><Layout.Header><Layout.Label>Sections</Layout.Label></Layout.Header></Layout.Nav>
        <Layout.List><Layout.Item>One</Layout.Item></Layout.List>
        <Layout.Rule />
        <Layout.Table><Layout.Body><Layout.Row><Layout.Cell>Cell</Layout.Cell></Layout.Row></Layout.Body></Layout.Table>
      </Layout.Root>
    }
  `)
  await act(async () => root.render(<Ts0View {...compiled} />))
  expect(host.querySelector("section nav header label")?.textContent).toBe(
    "Sections"
  )
  expect(host.querySelector("section ul li")?.textContent).toBe("One")
  expect(host.querySelector("section table tbody tr td")?.textContent).toBe(
    "Cell"
  )
  expect(host.querySelector("section hr")).not.toBeNull()
})

it("renders a range DatePicker without adding named fields to the host form", async () => {
  const compiled = compileUiSdkView(`
    export const View = () => <DatePicker mode="range" months={1}
      defaultValue={["2026-10-16", "2026-10-18"]} />
  `)
  await act(async () =>
    root.render(
      <form>
        <Ts0View {...compiled} />
      </form>
    )
  )
  expect(host.querySelectorAll('form input:not([type="hidden"])')).toHaveLength(
    2
  )
  expect(host.querySelector('form input[type="hidden"]')).toBeNull()
})

it("renders generated Command, Combobox, Calendar, Tree, Pagination and ScrollArea parts", async () => {
  const compiled = compileUiSdkView(`
    export function View() {
      return <>
        <Command aria-label="Actions">
          <CommandInput placeholder="Find an action" />
          <CommandList>
            <CommandItems items={[ "save", { value: "rename", label: "Rename", keywords: ["edit"] } ]} />
          </CommandList>
        </Command>
        <Combobox defaultQuery="Planet">
          <ComboboxInput aria-label="Destination" />
        </Combobox>
        <Calendar defaultMonth="2026-10" monthFormat="long">
          <CalendarHeading />
          <CalendarGrid><CalendarWeekdays /><CalendarWeeks /></CalendarGrid>
        </Calendar>
        <Tree defaultExpanded={["src"]}>
          <TreeItems items={[{ value: "src", label: "Source", children: [
            { value: "main", label: "Main file" }
          ] }]} />
        </Tree>
        <Pagination aria-label="Pages" pageCount={3}>
          <PaginationList><PaginationItem><PaginationLink page={2} href="/page/2">Two</PaginationLink></PaginationItem></PaginationList>
        </Pagination>
        <ScrollArea><ScrollAreaViewport className="demo-viewport"><ScrollAreaContent>Scrollable</ScrollAreaContent></ScrollAreaViewport></ScrollArea>
      </>
    }
  `)
  await act(async () => root.render(<Ts0View {...compiled} />))
  expect(host.querySelector('[placeholder="Find an action"]')).not.toBeNull()
  expect(host.textContent).toContain("Rename")
  expect(
    host.querySelector<HTMLInputElement>('[aria-label="Destination"]')?.value
  ).toBe("Planet")
  expect(host.querySelector("h2")?.textContent).toMatch(/October/)
  expect(host.querySelector("table tbody td")).not.toBeNull()
  expect(host.querySelector('[role="tree"]')?.textContent).toContain(
    "Main file"
  )
  expect(host.querySelector('[aria-label="Pages"]')?.outerHTML).toContain(
    'href="/page/2"'
  )
  expect(host.querySelector(".demo-viewport")?.textContent).toBe("Scrollable")
})

it("renders the generated ToastRegion using a host toaster override", async () => {
  const toaster = createToaster()
  function HostToastRegion(props: ToastRegionProps) {
    return <ToastRegion {...props} toaster={toaster} />
  }
  const ui = createUiSdkCatalog({
    allow: ["ToastRegion"],
    components: { ToastRegion: HostToastRegion },
  })
  const compiled = compileUiSdkView(
    'export const View = () => <ToastRegion side="top" aria-label="Test notifications" />',
    { ui }
  )
  await act(async () => root.render(<Ts0View {...compiled} />))
  await act(async () => {
    toaster("Saved draft", { description: "Ready to review" })
  })
  expect(document.body.textContent).toContain("Saved draft")
  expect(document.body.textContent).toContain("Ready to review")
})

it("runs a guest rating alongside native tabs and button parts", async () => {
  const source =
    rating +
    ratingView
      .replace(
        "return <Rating.Root",
        `return <Tabs defaultValue="review">
      <TabsList aria-label="Review tabs">
        <TabsTab value="review">Review</TabsTab>
        <TabsTab value="notes">Notes</TabsTab>
      </TabsList>
      <TabsPanel value="review"><Rating.Root`
      )
      .replace(
        "</Rating.Root>",
        `</Rating.Root><Button>Save review</Button></TabsPanel>
      <TabsPanel value="notes">Review notes</TabsPanel>
    </Tabs>`
      )
  const compiled = compileUiSdkView(source)
  await act(async () => root.render(<Ts0View {...compiled} />))

  expect(find("tab", "Review").getAttribute("aria-selected")).toBe("true")
  expect(host.querySelector('button[data-slot="button"]')?.textContent).toBe(
    "Save review"
  )
  expect(find("radiogroup").style.getPropertyValue("--star-size")).toBe("20px")
  await act(async () => star(1).focus())
  expect(star(1).tabIndex).toBe(0)
  expect(await press(star(1), "ArrowRight")).toBe(true)
  expect(document.activeElement).toBe(star(2))
  expect(star(2).getAttribute("aria-checked")).toBe("true")
  expect(await press(star(2), "ArrowLeft")).toBe(true)
  expect(document.activeElement).toBe(star(1))
  await act(async () => star(3).click())
  expect(star(3).getAttribute("aria-checked")).toBe("true")
  expect(star(1).hasAttribute("data-filled")).toBe(true)
  expect(star(4).hasAttribute("data-filled")).toBe(false)
  const entry = agent.snapshot().find((entry) => entry.label === "Rating")
  expect(entry).toMatchObject({ actions: ["rate"], value: 3 })
  expect(entry?.items).toContainEqual({ value: "4", label: "4 stars" })
  expect((await step({ ref: "Rating", action: "rate", args: [4] })).ok).toBe(
    true
  )
  expect(star(4).getAttribute("aria-checked")).toBe("true")
  expect(star(4).hasAttribute("data-filled")).toBe(true)
})

it("moves grid focus with zero guest calls after warm-up and refuses a third seat", async () => {
  const compiled = compileUiSdkView(seats)
  await act(async () => root.render(<Ts0View {...compiled} />))

  expect(seat("A2").getAttribute("aria-disabled")).toBe("true")
  expect(seat("A1").tabIndex).toBe(0)
  await act(async () => seat("A1").focus())
  expect(await press(seat("A1"), "ArrowRight")).toBe(true)
  expect(document.activeElement).toBe(seat("A3"))
  expect(await press(seat("A3"), "ArrowLeft")).toBe(true)
  expect(document.activeElement).toBe(seat("A1"))

  const { metrics } = compiled.primitives.Seats!
  const before = metrics.calls
  expect(await press(seat("A1"), "ArrowRight")).toBe(true)
  expect(document.activeElement).toBe(seat("A3"))
  expect(seat("A3").tabIndex).toBe(0)
  expect(seat("A1").tabIndex).toBe(-1)
  expect(await press(seat("A3"), "ArrowLeft")).toBe(true)
  expect(document.activeElement).toBe(seat("A1"))
  expect(metrics.calls - before).toBe(0)

  expect(await press(seat("A1"), " ")).toBe(true)
  expect(seat("A1").getAttribute("aria-selected")).toBe("true")
  await act(async () => seat("A1").click())
  expect(seat("A1").getAttribute("aria-selected")).toBe("false")
  expect(await press(seat("A1"), "Enter")).toBe(true)
  expect(seat("A1").getAttribute("aria-selected")).toBe("true")
  expect(agent.snapshot()).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        label: "Seats",
        value: ["A1"],
        actions: ["toggle"],
      }),
    ])
  )
  expect(
    (await step({ ref: "Seats", action: "toggle", args: ["B1"] })).ok
  ).toBe(true)
  expect(seat("B1").getAttribute("aria-selected")).toBe("true")
  expect(
    (await step({ ref: "Seats", action: "toggle", args: ["B2"] })).ok
  ).toBe(false)
  expect(
    (await step({ ref: "Seats", action: "toggle", args: ["A2"] })).ok
  ).toBe(false)
  expect(seat("B2").getAttribute("aria-selected")).toBe("false")
  expect(seat("A2").getAttribute("aria-selected")).toBe("false")
})

it("refuses pickup and agent movement of a pinned priority", async () => {
  const compiled = compileUiSdkView(priorities)
  await act(async () => root.render(<Ts0View {...compiled} />))

  const pinned = find("option", "P0")
  const second = find("option", "P1")
  await act(async () => pinned.focus())
  expect(await press(pinned, " ")).toBe(false)
  expect(pinned.getAttribute("aria-selected")).toBe("false")
  expect(await press(pinned, "ArrowDown")).toBe(true)
  expect(document.activeElement).toBe(second)
  expect(await press(second, " ")).toBe(true)
  expect(second.getAttribute("aria-selected")).toBe("true")
  expect(await press(second, "Escape")).toBe(true)
  expect(second.getAttribute("aria-selected")).toBe("false")

  expect(
    (await step({ ref: "Priority", action: "move", args: ["P0", 1] })).ok
  ).toBe(false)
  expect(
    (await step({ ref: "Priority", action: "move", args: ["P1", 0] })).ok
  ).toBe(false)
  expect(
    (await step({ ref: "Priority", action: "move", args: ["P1", 2] })).ok
  ).toBe(true)
  expect(agent.snapshot()).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        label: "Priority",
        value: ["P0", "P2", "P1"],
        actions: ["move"],
      }),
    ])
  )
})

it("keeps a native star button inert inside a host form", async () => {
  const compiled = compileUiSdkView(rating + ratingView)
  const submit = vi.fn((event: Event) => event.preventDefault())
  host.addEventListener("submit", submit)
  await act(async () =>
    root.render(
      <form>
        <Ts0View {...compiled} />
      </form>
    )
  )
  expect(star(2).getAttribute("type")).toBe("button")
  await act(async () => star(2).click())
  expect(star(2).getAttribute("aria-checked")).toBe("true")
  expect(submit).not.toHaveBeenCalled()
})

it("commits a controlled guest rating through the view reducer", async () => {
  const view = ratingView
    .replace(
      "export function View()",
      `
      export const initialState = () => ({ value: 1 })
      export const reducer = (state, action) =>
        action.type === "rate" ? { value: action.value } : state
      export function View(data, state)`
    )
    .replace(
      "defaultValue={1}",
      'value={state.value} onValueChange={{ type: "rate" }}'
    )
  const compiled = compileUiSdkView(rating + view)
  const onStateChange = vi.fn()
  await act(async () =>
    root.render(<Ts0View {...compiled} onStateChange={onStateChange} />)
  )
  expect(star(1).getAttribute("aria-checked")).toBe("true")
  await act(async () => star(3).click())
  expect(star(3).getAttribute("aria-checked")).toBe("true")
  expect(onStateChange).toHaveBeenLastCalledWith(
    { value: 3 },
    { type: "rate", value: 3 }
  )
})

it("accepts createChange calls without an explicit details argument", async () => {
  const source =
    rating.replace(
      'change("value", value, { reason: "item-press" })',
      'change("value", value)'
    ) + ratingView
  const compiled = compileUiSdkView(source)
  await act(async () => root.render(<Ts0View {...compiled} />))
  await act(async () => star(4).click())
  expect(star(4).getAttribute("aria-checked")).toBe("true")
})
