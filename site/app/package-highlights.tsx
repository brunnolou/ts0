"use client"

import { useRef, type ReactNode } from "react"

function PackageHighlights({ children }: { children: ReactNode }) {
  const tiles = useRef<{ pointer: Element | null; focus: Element | null }>({
    pointer: null,
    focus: null,
  })

  function highlight(
    root: HTMLDivElement,
    target: EventTarget | null,
    source: "pointer" | "focus"
  ) {
    const row =
      target instanceof Element && target.closest("a[data-package-for]")
    const id = row && row.getAttribute("data-package-for")
    const previous = tiles.current.pointer ?? tiles.current.focus
    tiles.current[source] = id ? root.querySelector(`#${CSS.escape(id)}`) : null
    const active = tiles.current.pointer ?? tiles.current.focus
    if (previous !== active) {
      previous?.removeAttribute("data-highlighted")
      active?.setAttribute("data-highlighted", "")
    }
  }

  return (
    <div
      className="mt-8 grid items-stretch border border-rule lg:grid-cols-[.9fr_1.1fr]"
      onPointerOver={(event) => {
        if (event.pointerType !== "touch") {
          highlight(event.currentTarget, event.target, "pointer")
        }
      }}
      onPointerLeave={(event) => {
        if (event.pointerType !== "touch") {
          highlight(event.currentTarget, null, "pointer")
        }
      }}
      onFocus={(event) =>
        highlight(
          event.currentTarget,
          event.target.matches(":focus-visible") ? event.target : null,
          "focus"
        )
      }
      onBlur={(event) => highlight(event.currentTarget, null, "focus")}
    >
      {children}
    </div>
  )
}

export { PackageHighlights }
