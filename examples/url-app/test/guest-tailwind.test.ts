// @vitest-environment jsdom

import { flushSync } from "react-dom"
import { describe, expect, it, vi } from "vitest"
import { collectClasses, createGuestTailwind } from "../src/guest-tailwind"
import { mountProgram } from "../src/render"

describe("guest Tailwind candidates", () => {
  it("accepts named utilities, bounded variants, numeric lengths and hex colors", () => {
    const classes = new Set<string>()
    collectClasses(
      "grid md:focus:hover:bg-red-500 -mt-2 w-1/2! bg-[#dbeafe]/50 w-[25.5rem] w-1/2!",
      classes
    )
    expect(classes.size).toBe(6)
  })

  it.each([
    "hover:focus:active:disabled:p-2",
    "p-[" + "x".repeat(96) + "]",
    "[&>p]:px-2",
    "[color:red]",
    "bg-[url(photo)]",
    "bg-[var(--ink)]",
    "w-(--card)",
    "p-999999",
  ])("rejects class syntax outside the supported subset", (token) => {
    expect(() => collectClasses(token, new Set())).toThrow(/Unsupported/)
  })

  it("bounds class collection before compilation", () => {
    expect(() => collectClasses("p-2 ".repeat(65), new Set())).toThrow(/64/)
    expect(() => collectClasses("a".repeat(2049), new Set())).toThrow(/2048/)
    const seen = new Set<string>()
    for (let i = 0; i < 512; i++) {
      collectClasses("w-" + i, seen)
    }
    expect(() => collectClasses("w-512", seen)).toThrow(/512/)
  })
})

it("applies real Tailwind CSS for computed classes after reducer actions and only while opted in", async () => {
  // jsdom provides constructable stylesheets without Document#adoptedStyleSheets.
  document.adoptedStyleSheets = []
  const css = vi.spyOn(CSSStyleSheet.prototype, "replaceSync")
  const styles = await createGuestTailwind(document)
  const container = document.createElement("main")
  const onError = vi.fn()
  const source = `
    export const initialState = () => 0
    export const reducer = (n, action) => n + 1
    export function View(data, n) {
      return <button onClick={{ type: "next" }} className={n === 2 ? "" : "grid md:gap-6 focus:underline w-" + (n === 0 ? 17 : 23)}>Next</button>
    }`
  const unmount = flushSync(() =>
    mountProgram(container, source, onError, undefined, styles)
  )
  try {
    expect(document.adoptedStyleSheets).toHaveLength(1)
    const first = css.mock.calls.at(-1)?.[0]
    expect(first).toContain(".grid {")
    expect(first).toContain(".w-17 {")
    expect(first).toContain("width >= 48rem")
    expect(first).toContain(":focus")
    expect(first).toContain("@layer base")
    const button = container.querySelector("button")!
    flushSync(() => button.click())
    expect(button.className).toContain("w-23")
    expect(css.mock.calls.at(-1)?.[0]).toContain(".w-23 {")
    flushSync(() => button.click())
    expect(document.adoptedStyleSheets).toHaveLength(0)
    expect(onError).not.toHaveBeenCalled()
  } finally {
    unmount()
    css.mockRestore()
  }
})

it("caps distinct candidates across successive renders and releases the sheet", async () => {
  document.adoptedStyleSheets = []
  const styles = await createGuestTailwind(document)
  styles.apply(new Set(Array.from({ length: 512 }, (_, index) => "w-" + index)))
  expect(() => styles.apply(new Set(["w-512"]))).toThrow(/512/)
  styles.detach()
  expect(document.adoptedStyleSheets).toHaveLength(0)
})
