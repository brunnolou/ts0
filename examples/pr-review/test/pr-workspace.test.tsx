// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { expect, it, vi } from "vitest"
import type { HostRuntime } from "../src/components/host/host-runtime"
import { PrWorkspace } from "../src/components/host/pr-workspace"

let host: HostRuntime

vi.mock("../src/components/host/floating-chat-panel", () => ({
  FloatingChatPanel({ host: runtime }: { host: HostRuntime }) {
    host = runtime
    return null
  },
}))

vi.mock("../src/runtime/guest-tailwind", () => ({
  createGuestTailwind: () => ({ apply: async () => {}, detach: () => {} }),
}))

const liveSource = `
export const initialState = () => ({ count: 0 })
export const reducer = (state, action) => ({ count: state.count + 1 })
export const View = (data, state) => (
  <Button onClick={{ type: "increment" }}>Count: {state.count}</Button>
)
`

it("restores the live guest state after discarding a streamed preview", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  try {
    await act(() => root.render(<PrWorkspace />))
    const { store } = host
    await act(() => store.setSource(liveSource))

    const count = () => container.querySelector("main button")?.textContent
    expect(count()).toBe("Count: 0")
    await act(() =>
      container.querySelector<HTMLButtonElement>("main button")!.click()
    )
    expect(count()).toBe("Count: 1")

    await act(async () => {
      store.streamSource("export const View = () => <p>Draft preview</p>")
      await store.endStream()
    })
    expect(container.querySelector("main")?.textContent).toContain(
      "Draft preview"
    )
    expect(count()).toBeUndefined()

    await act(() => store.clearStream())
    expect(count()).toBe("Count: 1")

    await act(() => store.setSource(liveSource.replace("Count:", "New count:")))
    expect(count()).toBe("New count: 0")
  } finally {
    await act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  }
})
