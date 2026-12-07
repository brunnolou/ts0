// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { expect, it, vi } from "vitest"
import { Workbench } from "../src/workbench"

const evaluations = vi.hoisted(() => vi.fn())
vi.mock("@ts0/core", async (importOriginal) => {
  const core = await importOriginal<typeof import("@ts0/core")>()
  return {
    ...core,
    compile(...args: Parameters<typeof core.compile>) {
      const program = core.compile(...args)
      return {
        ...program,
        call(name: string, input?: Parameters<typeof program.call>[1]) {
          if (args[1]?.jsx && name === "View") {
            evaluations()
          }
          return program.call(name, input)
        },
      }
    },
  }
})

HTMLDialogElement.prototype.showModal ??= function () {
  this.open = true
}
HTMLDialogElement.prototype.close ??= function () {
  this.open = false
}

it.each([
  ["Operate", 4],
  ["Stream widgets", 6], // Four slots, one retry, and one editor validation.
  ["Self-heal", 5],
] as const)(
  "evaluates only the candidates needed for %s",
  async (mode, count) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    vi.useFakeTimers()
    const container = document.createElement("div")
    const root = createRoot(container)
    try {
      const button = (label: string) => {
        const match = [...container.querySelectorAll("button")].find(
          (item) => item.textContent?.trim() === label
        )
        if (!match) {
          throw new Error(`Missing button: ${label}`)
        }
        return match
      }
      evaluations.mockClear()
      await act(async () => root.render(<Workbench />))
      if (mode !== "Operate") {
        evaluations.mockClear()
        await act(async () => button(mode).click())
        for (let elapsed = 0; elapsed < 1400; elapsed += 70) {
          await act(async () => vi.advanceTimersByTimeAsync(70))
        }
      }
      if (mode === "Stream widgets") {
        const overview = container.querySelector(
          '[aria-label="Loading overview"]'
        )
        expect(overview?.textContent).toContain("Waiting for SLA policy")
        for (const label of [
          "Ranked incident queue",
          "Regional exposure",
          "Incident detail",
        ]) {
          expect(
            container.querySelector(`[aria-label="${label}"]`)
          ).not.toBeNull()
        }
        expect(evaluations).toHaveBeenCalledTimes(4)
        await act(async () => button("Code & sandbox").click())
        const program =
          container.querySelector<HTMLSelectElement>("dialog select")
        if (!program) {
          throw new Error("Missing guest program selector.")
        }
        await act(async () => {
          program.value = "kpis"
          program.dispatchEvent(new Event("change", { bubbles: true }))
        })
        await act(async () => button("Close").click())
        expect(container.querySelector('[aria-label="Loading overview"]')).toBe(
          overview
        )
        expect(
          container.querySelector('[aria-label="Incident overview"]')
        ).toBeNull()
        await act(async () => vi.advanceTimersByTimeAsync(1_000))
        expect(container.textContent).toContain("SLA due within 30 min")
        expect(
          container.querySelector('[aria-label="Loading overview"]')
        ).toBeNull()
      }
      expect(container.textContent).toContain("Regional exposure")
      expect(evaluations).toHaveBeenCalledTimes(count)
      evaluations.mockClear()
      if (mode === "Operate") {
        await act(async () => button("Code & sandbox").click())
        await act(async () => button("Validate & inspect imports").click())
        expect(container.textContent).toContain("Using the current evaluation")
        expect(evaluations).not.toHaveBeenCalled()
        await act(async () => button("Close").click())
      }
      await act(async () => button("Start live feed").click())
      expect(evaluations).not.toHaveBeenCalled()
      await act(async () => vi.advanceTimersByTimeAsync(500))
      expect(evaluations).toHaveBeenCalledTimes(4)
    } finally {
      await act(async () => root.unmount())
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  }
)
