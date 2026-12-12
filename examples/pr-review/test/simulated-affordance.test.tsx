// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, expect, it, vi } from "vitest"
import { RepositoryHeader } from "../src/components/host/repository-header"

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)

afterEach(() => {
  document.body.innerHTML = ""
})

it("follows movement over individual simulated targets and clears on background", async () => {
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  try {
    await act(() =>
      root.render(<RepositoryHeader repository="ts0-dev/checkout" />)
    )
    const logo = container.querySelector('[role="link"]')!
    const move = async (target: Element, x: number, y: number) => {
      await act(() =>
        target.dispatchEvent(
          new MouseEvent("pointermove", {
            bubbles: true,
            clientX: x,
            clientY: y,
          })
        )
      )
    }
    await move(logo, 30, 20)
    let tooltip = document.querySelector<HTMLElement>('[role="tooltip"]')!
    expect(tooltip.textContent).toBe(
      "GitHub navigation is simulated in this demo."
    )
    expect(tooltip.style.left).toBe("44px")
    await move(logo, 45, 28)
    tooltip = document.querySelector<HTMLElement>('[role="tooltip"]')!
    expect(tooltip.style.left).toBe("59px")
    expect(tooltip.style.top).toBe("42px")
    const bounds = vi
      .spyOn(tooltip, "getBoundingClientRect")
      .mockReturnValue({ width: 280, height: 34 } as DOMRect)
    await move(logo, innerWidth - 2, innerHeight - 2)
    expect(tooltip.style.left).toBe(`${innerWidth - 288}px`)
    expect(tooltip.style.top).toBe(`${innerHeight - 50}px`)
    bounds.mockRestore()
    await act(() =>
      logo.dispatchEvent(
        new MouseEvent("pointerout", {
          bubbles: true,
          relatedTarget: container,
        })
      )
    )
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
    await move(container.querySelector("header")!, 300, 50)
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
    expect(
      container.querySelector('[data-slot="badge"]')?.closest("[tabindex]")
    ).toBeNull()
  } finally {
    await act(() => root.unmount())
  }
})

it("describes disabled search on focus and dismisses on Escape and blur", async () => {
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  try {
    await act(() =>
      root.render(<RepositoryHeader repository="ts0-dev/checkout" />)
    )
    const input = container.querySelector<HTMLInputElement>(
      'input[aria-label="Search repository"]'
    )!
    expect(input.disabled).toBe(true)
    const target = input.closest<HTMLElement>('[tabindex="0"]')!
    await act(() => target.focus())
    const tooltip = document.querySelector('[role="tooltip"]')!
    expect(tooltip.textContent).toBe(
      "Repository search is simulated in this demo."
    )
    expect(target.getAttribute("aria-describedby")).toBe(tooltip.id)
    await act(() =>
      target.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      )
    )
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
    await act(() => target.blur())
    expect(target.hasAttribute("aria-describedby")).toBe(false)
  } finally {
    await act(() => root.unmount())
  }
})
