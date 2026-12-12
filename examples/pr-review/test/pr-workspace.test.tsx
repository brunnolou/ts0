// @vitest-environment jsdom
import { act } from "react"
import { createRoot, hydrateRoot } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterAll, beforeAll, expect, it, vi } from "vitest"
import type { HostRuntime } from "../src/components/host/host-runtime"
import { PrWorkspace } from "../src/components/host/pr-workspace"

let host: HostRuntime

// jsdom does not implement the Web Animations API used by guest panels.
beforeAll(() => {
  Object.defineProperty(Element.prototype, "getAnimations", {
    configurable: true,
    value: () => [],
  })
})

afterAll(() => {
  Reflect.deleteProperty(Element.prototype, "getAnimations")
})

vi.mock("../src/components/host/floating-chat-panel", () => ({
  FloatingChatPanel({
    host: runtime,
    open,
    onClose,
  }: {
    host: HostRuntime
    open: boolean
    onClose: () => void
  }) {
    host = runtime
    return open ? (
      <aside aria-label="ts0 host panel">
        <button onClick={onClose}>Close host panel</button>
      </aside>
    ) : null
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

it("keeps the host header and restores guest state across streamed previews", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  try {
    await act(() => root.render(<PrWorkspace />))
    const { store } = host
    const header = () =>
      container.querySelector('header[aria-label="Repository"]')
    const repository = header()!
    expect(repository).not.toBeNull()
    expect(repository.textContent).toContain("ts0-dev")
    expect(
      repository.querySelector(
        'nav[aria-label="Repository sections"] [aria-current="page"]'
      )?.textContent
    ).toBe("Pull requests")
    expect(repository.querySelector("[data-ts0-node]")).toBeNull()
    expect(container.querySelector("main")?.contains(repository)).toBe(false)
    const repositoryMarkup = repository.innerHTML
    await act(() => store.setSource(liveSource))
    expect(header()).toBe(repository)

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
    expect(header()).toBe(repository)
    expect(repository.innerHTML).toBe(repositoryMarkup)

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

it("opens the host panel during SSR and hydration and allows close/reopen", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const container = document.createElement("div")
  container.innerHTML = renderToString(<PrWorkspace />)
  document.body.append(container)
  const panel = () =>
    container.querySelector('aside[aria-label="ts0 host panel"]')
  expect(panel()).not.toBeNull()
  expect(container.textContent).not.toContain("Reshape PR")
  const errors: unknown[] = []
  const root = hydrateRoot(container, <PrWorkspace />, {
    onRecoverableError: (error) => errors.push(error),
  })
  try {
    await act(async () => {})
    expect(panel()).not.toBeNull()
    expect(errors).toEqual([])
    await act(() => panel()!.querySelector("button")!.click())
    expect(panel()).toBeNull()
    const reopen = [...container.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("Reshape PR")
    )!
    expect(reopen).toBeDefined()
    await act(() => reopen.click())
    expect(panel()).not.toBeNull()
    expect(container.textContent).not.toContain("Reshape PR")
  } finally {
    await act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  }
})
