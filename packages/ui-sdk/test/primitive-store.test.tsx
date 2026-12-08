// @vitest-environment jsdom
import { createAgent } from "@ui-sdk/react/agent"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { expect, it, vi } from "vitest"
import { compileGuestPrimitive } from "../src/index.js"

const source = `
import { definePrimitive } from "@ts0/ui-sdk/guest"
export const primitive = () => definePrimitive({
  name: "disclosure",
  state: () => ({ expanded: false }),
  api: context => ({
    toggle: () => {
      context.store.set({ expanded: !context.store.get().expanded })
    },
    refuse: () => {
      context.store.set({ expanded: false })
      return false
    }
  }),
  slots: slot => ({
    root: slot({ attrs: () => ({ role: "group", "aria-label": "Details" }) }),
    panel: slot({ present: state => state.expanded })
  }),
  agent: { actions: ["toggle", "refuse"] }
})`

it("publishes local store changes only after the guest accepts the action", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal("__UI_SDK_STRICT__", true)
  const warnings = vi.spyOn(console, "warn")
  const errors = vi.spyOn(console, "error")
  const host = document.createElement("main")
  document.body.append(host)
  const root = createRoot(host)
  try {
    const {
      parts: { Root, Panel },
    } = compileGuestPrimitive(source, { tags: { root: "div", panel: "span" } })
    await act(async () =>
      root.render(
        <Root>
          <Panel>Content</Panel>
        </Root>
      )
    )
    const agent = createAgent()
    const activate = (action: string) =>
      act(async () => {
        const result = await agent.act({ steps: [{ ref: "Details", action }] })
        expect(result.ok).toBe(action !== "refuse")
      })
    expect(host.textContent).toBe("")
    await activate("toggle")
    expect(host.textContent).toBe("Content")
    await activate("refuse")
    expect(host.textContent).toBe("Content")
    await activate("toggle")
    expect(host.textContent).toBe("")
    expect(warnings).not.toHaveBeenCalled()
    expect(errors).not.toHaveBeenCalled()
  } finally {
    await act(async () => root.unmount())
    host.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

const stagedSelectionSource = `
import { createSelection, definePrimitive } from "@ts0/ui-sdk/guest"
export const primitive = () => definePrimitive({
  name: "staged-list",
  options: { value: "list", onValueChange: "callback" },
  controlled: ["value"],
  state: options => ({ value: options.value ?? [], order: ["a"], limit: 1 }),
  api: context => {
    const selection = createSelection(context, {
      key: "value",
      order: "order",
      multiple: true,
      selectable: (state, key) => state.order.includes(key),
      accept: (state, next) => next.length <= state.limit,
    })
    return {
      selection,
      addAndSelect: key => {
        const state = context.store.get()
        context.store.set({ order: [...state.order, key], limit: state.limit + 1 })
        selection.select(key, { reason: "item-press" })
      },
      addAndRefuse: key => {
        const state = context.store.get()
        context.store.set({ order: [...state.order, key], limit: 0 })
        selection.select(key, { reason: "item-press" })
      },
    }
  },
  slots: slot => ({
    root: slot({
      attrs: state => ({
        role: "listbox",
        "aria-label": "Staged list",
        "data-order": state.order.join(","),
        "data-limit": String(state.limit),
      }),
    }),
  }),
  agent: { actions: ["addAndSelect", "addAndRefuse"] },
})`

it("evaluates behavior commands against staged state patches and rolls back on refusal", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal("__UI_SDK_STRICT__", true)
  const warnings = vi.spyOn(console, "warn")
  const errors = vi.spyOn(console, "error")
  const host = document.createElement("main")
  document.body.append(host)
  const root = createRoot(host)
  try {
    const {
      parts: { Root },
    } = compileGuestPrimitive(stagedSelectionSource, { tags: { root: "div" } })
    await act(async () => root.render(<Root />))
    const agent = createAgent()
    const listbox = host.querySelector<HTMLElement>('[role="listbox"]')!
    expect(listbox.getAttribute("data-order")).toBe("a")
    expect(listbox.getAttribute("data-limit")).toBe("1")

    let result!: Awaited<ReturnType<typeof agent.act>>
    await act(async () => {
      result = await agent.act({
        steps: [{ ref: "Staged list", action: "addAndSelect", args: ["b"] }],
      })
    })
    expect(result.ok).toBe(true)
    expect(listbox.getAttribute("data-order")).toBe("a,b")
    expect(listbox.getAttribute("data-limit")).toBe("2")
    expect(agent.snapshot()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: "Staged list", value: ["b"] }),
      ])
    )

    await act(async () => {
      result = await agent.act({
        steps: [{ ref: "Staged list", action: "addAndRefuse", args: ["c"] }],
      })
    })
    expect(result.ok).toBe(false)
    expect(listbox.getAttribute("data-order")).toBe("a,b")
    expect(listbox.getAttribute("data-limit")).toBe("2")
    expect(agent.snapshot()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: "Staged list", value: ["b"] }),
      ])
    )
    expect(warnings).not.toHaveBeenCalled()
    expect(errors).not.toHaveBeenCalled()
  } finally {
    await act(async () => root.unmount())
    host.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})
