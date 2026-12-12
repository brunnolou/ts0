// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { expect, it, vi } from "vitest"
import { ResetViewDialog } from "../src/components/host/reset-view-dialog"

it("focuses Cancel, cancels with Cancel or Escape, and resets once on confirmation", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const animationDescriptor = Object.getOwnPropertyDescriptor(
    Element.prototype,
    "getAnimations"
  )
  const popoverDescriptor = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "showPopover"
  )
  Object.defineProperty(Element.prototype, "getAnimations", {
    configurable: true,
    value: () => [],
  })
  vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([
    {},
  ] as unknown as DOMRectList)
  Object.defineProperty(HTMLElement.prototype, "showPopover", {
    configurable: true,
    value(this: HTMLElement) {
      this.removeAttribute("popover")
    },
  })
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  const reset = vi.fn()
  const button = (text: string) =>
    Array.from(document.querySelectorAll("button")).find(
      (element) => element.textContent === text
    )!
  try {
    await act(() => root.render(<ResetViewDialog onReset={reset} />))
    const trigger = button("Reset")
    const open = async () => {
      await act(() => {
        trigger.focus()
        trigger.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
        )
        trigger.click()
      })
      expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
        "This restores the default PR view and clears your conversation."
      )
      await vi.waitFor(() =>
        expect(document.activeElement).toBe(button("Cancel"))
      )
      expect(reset).not.toHaveBeenCalled()
    }

    await open()
    await act(() => button("Cancel").click())
    expect(reset).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(trigger)

    await open()
    await act(() => {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      )
    })
    expect(reset).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(trigger)

    await open()
    const confirm = button("Reset view and conversation")
    await act(() => {
      confirm.click()
      confirm.click()
    })
    expect(reset).toHaveBeenCalledTimes(1)
    expect(document.activeElement).toBe(trigger)
  } finally {
    await act(() => root.unmount())
    container.remove()
    for (const [prototype, key, descriptor] of [
      [Element.prototype, "getAnimations", animationDescriptor],
      [HTMLElement.prototype, "showPopover", popoverDescriptor],
    ] as const) {
      if (descriptor) {
        Object.defineProperty(prototype, key, descriptor)
      } else {
        Reflect.deleteProperty(prototype, key)
      }
    }
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})
