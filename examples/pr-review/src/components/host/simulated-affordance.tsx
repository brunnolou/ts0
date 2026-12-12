"use client"

import { useId, useLayoutEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { createPortal } from "react-dom"
import { cn } from "@/lib/utils"

type Point = { x: number; y: number }

/** Explains a simulated affordance without intercepting clicks or inspection. */
function SimulatedAffordance({
  children,
  message,
  className,
  role = "link",
}: {
  readonly children: ReactNode
  readonly message: string
  readonly className?: string
  readonly role?: "link" | "group"
}) {
  const id = useId()
  const tooltip = useRef<HTMLSpanElement>(null)
  const [anchor, setAnchor] = useState<Point | null>(null)
  const [position, setPosition] = useState<Point | null>(null)

  useLayoutEffect(() => {
    if (!anchor || !tooltip.current) {
      setPosition(null)
      return
    }
    const { width, height } = tooltip.current.getBoundingClientRect()
    const margin = 8
    const gap = 14
    setPosition({
      x: Math.max(
        margin,
        Math.min(anchor.x + gap, innerWidth - width - margin)
      ),
      y: Math.max(
        margin,
        anchor.y + gap + height <= innerHeight - margin
          ? anchor.y + gap
          : anchor.y - height - gap
      ),
    })
  }, [anchor])

  return (
    <span
      role={role}
      aria-disabled={role === "link" ? true : undefined}
      aria-describedby={anchor ? id : undefined}
      tabIndex={0}
      className={cn(
        "inline-flex outline-offset-4 focus-visible:outline-2 focus-visible:outline-gh-accent-fg",
        className
      )}
      onPointerMove={(event) => {
        if (event.pointerType !== "touch") {
          setAnchor({ x: event.clientX, y: event.clientY })
        }
      }}
      onPointerLeave={() => setAnchor(null)}
      onFocus={(event) => {
        const box = event.currentTarget.getBoundingClientRect()
        setAnchor({ x: box.left, y: box.bottom })
      }}
      onBlur={() => setAnchor(null)}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          setAnchor(null)
        }
      }}
    >
      {children}
      {anchor &&
        createPortal(
          <span
            ref={tooltip}
            id={id}
            role="tooltip"
            className="pointer-events-none fixed z-50 w-max max-w-[calc(100vw-16px)] rounded-md border border-gh-border bg-gh-subtle px-3 py-2 text-xs text-gh-fg shadow-lg"
            style={{
              left: position?.x ?? 0,
              top: position?.y ?? 0,
              visibility: position ? "visible" : "hidden",
            }}
          >
            {message}
          </span>,
          document.body
        )}
    </span>
  )
}

export { SimulatedAffordance }
