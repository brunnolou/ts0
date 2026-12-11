// @vitest-environment jsdom
import { createAgent, type AgentStep } from "@ui-sdk/react/agent"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import {
  priorityCatalog,
  priorityComponents,
  priorityData,
} from "../../../site/app/ui-sdk/catalogs.js"
import { GuestView } from "../../../site/app/ui-sdk/guest-view.js"
import { prioritySource } from "../../../site/app/ui-sdk/snippets.js"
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
