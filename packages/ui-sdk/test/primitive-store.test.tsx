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
