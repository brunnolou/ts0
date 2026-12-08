// @vitest-environment jsdom
import { createAgent, type AgentStep } from "@ui-sdk/react/agent"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import {
  priorityCatalog,
  priorityComponents,
  priorityData,
  releaseCatalog,
  releaseComponents,
  releaseData,
  seatCatalog,
  seatComponents,
  seatData,
} from "../../../site/app/ui-sdk/catalogs.js"
import { GuestView } from "../../../site/app/ui-sdk/guest-view.js"
import {
  prioritySource,
  releaseSource,
  seatSource,
} from "../../../site/app/ui-sdk/snippets.js"
import { compileTsxView } from "../src/index.js"

let host: HTMLDivElement
let root: Root
let warnings: ReturnType<typeof vi.spyOn>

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
  // jsdom provides the DOM without layout or the browser's top layer.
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
  warnings = vi.spyOn(console, "warn")
})

afterEach(async () => {
  try {
    await act(async () => root.unmount())
    expect(warnings).not.toHaveBeenCalled()
  } finally {
    host.remove()
    warnings.mockRestore()
    vi.unstubAllGlobals()
  }
})

function element(selector: string, text?: string) {
  const match = Array.from(host.querySelectorAll<HTMLElement>(selector)).find(
    (entry) => text === undefined || entry.textContent?.trim() === text
  )
  if (!match) {
    throw new Error(`Missing SDK control ${selector} ${text ?? ""}`)
  }
  return match
}

const review = () => element('[role="tab"]', "Review")
const cell = (id: string) => element(`[role="gridcell"][aria-label^="${id} "]`)
const item = (id: string) => element(`[role="option"][data-value="${id}"]`)
const order = () =>
  Array.from(host.querySelectorAll('[role="option"]'), (node) =>
    node.getAttribute("data-value")
  )

async function press(target: HTMLElement, key: string) {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
  })
  await act(async () => target.dispatchEvent(event))
  return event.defaultPrevented
}

async function runAgent(
  agent: ReturnType<typeof createAgent>,
  ...steps: AgentStep[]
) {
  let request!: ReturnType<typeof agent.act>
  await act(async () => {
    request = agent.act({ steps })
  })
  return request
}

it("adapts controlled release controls and uses the same gate for people and agents", async () => {
  const view = compileTsxView(releaseSource, { catalog: releaseCatalog })
  if (!view.initialState) {
    throw new Error("Missing reducer.")
  }
  const initial = view.initialState(releaseData)
  expect(view.reducer(initial, { type: "tab", value: "review" })).toEqual(
    initial
  )
  const { metrics } = view.renderWithMetrics(releaseData, initial)
  expect(metrics.fuelUsed).toBeLessThan(2_000)
  expect(metrics.peakMemory).toBeLessThan(2_000)

  const agent = createAgent()
  await act(async () =>
    root.render(
      <GuestView
        view={view}
        defaultState={initial}
        data={releaseData}
        components={releaseComponents}
      />
    )
  )

  const snapshot = agent.snapshot()
  const labels = snapshot
    .filter(({ actions }) => actions.length > 0)
    .map(({ label }) => label)
  expect(labels).toEqual(
    expect.arrayContaining([
      "Release configurator",
      "Target environment",
      "Canary rollout",
      "Approval signed",
    ])
  )
  expect(labels.every(Boolean)).toBe(true)
  expect(new Set(labels).size).toBe(labels.length)

  await act(async () => review().click())
  expect(review().getAttribute("aria-selected")).toBe("false")
  await runAgent(agent, {
    ref: "Release configurator",
    action: "setValue",
    args: ["review"],
  })
  expect(review().getAttribute("aria-selected")).toBe("false")

  const canary = element('[role="slider"][aria-label="Canary rollout"]')
  expect(
    (
      await runAgent(agent, {
        ref: "Canary rollout",
        action: "setValue",
        args: [80],
      })
    ).ok
  ).toBe(true)
  expect((canary as HTMLInputElement).value).toBe("80")
  const environment = element('[role="combobox"]')
  await act(async () => environment.click())
  expect(environment.getAttribute("aria-expanded")).toBe("true")
  await press(environment, "Escape")
  expect(environment.getAttribute("aria-expanded")).toBe("false")

  expect(
    (
      await runAgent(
        agent,
        { ref: "Approval signed", action: "setChecked", args: [true] },
        { ref: "Release configurator", action: "setValue", args: ["review"] }
      )
    ).ok
  ).toBe(true)
  expect(review().getAttribute("aria-selected")).toBe("true")
  expect(host.textContent).toContain("Deploy to production at 80% canary.")
  expect((await runAgent(agent, { ref: "Undo", action: "press" })).ok).toBe(
    true
  )
  expect(review().getAttribute("aria-selected")).toBe("false")
  expect(element('[role="switch"]').getAttribute("aria-checked")).toBe("true")
})

it("moves grid focus around booked seats without running the reducer and caps semantic selection", async () => {
  const view = compileTsxView(seatSource, { catalog: seatCatalog })
  if (!view.initialState) {
    throw new Error("Missing reducer.")
  }
  const onStateChange = vi.fn()
  const agent = createAgent()
  await act(async () =>
    root.render(
      <GuestView
        view={view}
        defaultState={view.initialState(seatData)}
        data={seatData}
        components={seatComponents}
        onStateChange={onStateChange}
      />
    )
  )

  expect(cell("A1").tabIndex).toBe(0)
  expect(cell("A2").getAttribute("aria-disabled")).toBe("true")
  await act(async () => cell("A1").focus())
  await press(cell("A1"), "ArrowRight")
  expect(document.activeElement).toBe(cell("A3"))
  expect(cell("A3").tabIndex).toBe(0)
  expect(cell("A1").tabIndex).toBe(-1)
  expect(onStateChange).not.toHaveBeenCalled()

  expect(await press(cell("A3"), " ")).toBe(true)
  expect(cell("A3").getAttribute("aria-selected")).toBe("true")
  expect(agent.snapshot()).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        label: "Seat picker",
        actions: ["toggle"],
        value: ["A3"],
      }),
    ])
  )
  expect(
    (
      await runAgent(agent, {
        ref: "Seat picker",
        action: "toggle",
        args: ["B1"],
      })
    ).ok
  ).toBe(true)
  expect(cell("B1").getAttribute("aria-selected")).toBe("true")
  await runAgent(agent, { ref: "Seat picker", action: "toggle", args: ["B2"] })
  expect(cell("B2").getAttribute("aria-selected")).toBe("false")
  expect(host.textContent).toContain("Total: $45")
  expect(onStateChange).toHaveBeenCalledTimes(3)
})

it("previews and cancels keyboard moves, then enforces the pinned priority for keyboard and agent drops", async () => {
  const view = compileTsxView(prioritySource, { catalog: priorityCatalog })
  if (!view.initialState) {
    throw new Error("Missing reducer.")
  }
  const initial = view.initialState(priorityData)
  expect(
    view.reducer(initial, {
      type: "reorder",
      value: ["urgent", "tests", "docs"],
    })
  ).toEqual(initial)
  expect(
    view.reducer(initial, {
      type: "reorder",
      value: ["urgent", "urgent", "tests"],
    })
  ).toEqual(initial)
  const onStateChange = vi.fn()
  const agent = createAgent()
  await act(async () =>
    root.render(
      <GuestView
        view={view}
        defaultState={initial}
        data={priorityData}
        components={priorityComponents}
        onStateChange={onStateChange}
      />
    )
  )

  await act(async () => item("urgent").focus())
  await press(item("urgent"), "ArrowDown")
  expect(document.activeElement).toBe(item("tests"))
  expect(await press(item("tests"), " ")).toBe(true)
  await press(item("tests"), "ArrowDown")
  expect(order()).toEqual(["urgent", "docs", "tests"])
  expect(item("tests").getAttribute("aria-selected")).toBe("true")
  expect(onStateChange).not.toHaveBeenCalled()
  await press(item("tests"), "Escape")
  expect(order()).toEqual(["urgent", "tests", "docs"])
  expect(document.activeElement).toBe(item("tests"))

  await act(async () => item("urgent").focus())
  await press(item("urgent"), " ")
  await press(item("urgent"), "ArrowDown")
  await press(item("urgent"), " ")
  expect(order()).toEqual(["urgent", "tests", "docs"])
  expect(onStateChange).toHaveBeenCalledTimes(1)

  expect(agent.snapshot()).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ label: "Priority queue", actions: ["move"] }),
    ])
  )
  await runAgent(agent, {
    ref: "Priority queue",
    action: "move",
    args: ["urgent", 1],
  })
  expect(order()).toEqual(["urgent", "tests", "docs"])
  expect(
    (
      await runAgent(agent, {
        ref: "Priority queue",
        action: "move",
        args: ["tests", 2],
      })
    ).ok
  ).toBe(true)
  expect(order()).toEqual(["urgent", "docs", "tests"])
  expect((await runAgent(agent, { ref: "Undo", action: "press" })).ok).toBe(
    true
  )
  expect(order()).toEqual(["urgent", "tests", "docs"])
})
