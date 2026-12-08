// @vitest-environment jsdom
import { compileTsxView, Ts0View } from "@ts0/react"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, expect, it, vi } from "vitest"
import { createUiSdkCatalog } from "../src/catalog.js"

const source = `
export function initialState() { return { enabled: false } }
export function reducer(state, action) {
  if (action.type === "reset") { return { enabled: false } }
  return { enabled: action.value }
}
export function View(data, state) {
  return <>
    <Switch aria-label="Enabled" checked={state.enabled}
      onCheckedChange={{type: "enable"}}><SwitchThumb /></Switch>
    <Button onClick={{type: "reset"}}>Reset</Button>
  </>
}
`

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it("dispatches the SDK change value and handles a native button through a guest reducer", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal("__UI_SDK_STRICT__", true)
  const warnings = vi.spyOn(console, "warn")
  const errors = vi.spyOn(console, "error")
  const onStateChange = vi.fn()
  const { catalog, components } = createUiSdkCatalog({
    allow: ["Switch", "SwitchThumb", "Button"],
  })
  const view = compileTsxView(source, { catalog })
  const host = document.createElement("main")
  document.body.append(host)
  const root = createRoot(host)
  try {
    await act(() =>
      root.render(
        <Ts0View
          view={view}
          components={components}
          onStateChange={onStateChange}
        />
      )
    )
    const toggle = host.querySelector<HTMLElement>('[role="switch"]')!
    expect(toggle.getAttribute("aria-checked")).toBe("false")
    await act(() => toggle.click())
    expect(toggle.getAttribute("aria-checked")).toBe("true")
    expect(onStateChange).toHaveBeenLastCalledWith(
      { enabled: true },
      { type: "enable", value: true }
    )
    await act(() =>
      host.querySelector<HTMLButtonElement>('[data-slot="button"]')!.click()
    )
    expect(toggle.getAttribute("aria-checked")).toBe("false")
    expect(onStateChange).toHaveBeenLastCalledWith(
      { enabled: false },
      { type: "reset" }
    )
  } finally {
    await act(() => root.unmount())
    host.remove()
  }
  expect(warnings).not.toHaveBeenCalled()
  expect(errors).not.toHaveBeenCalled()
})
