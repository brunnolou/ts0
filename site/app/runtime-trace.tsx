"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"

function RuntimeTrace({ children }: { children: ReactNode }) {
  const trace = useRef<HTMLDivElement>(null)
  const [flowReady, setFlowReady] = useState(false)

  useEffect(() => {
    const root = trace.current
    const controls = root?.querySelector("fieldset")
    if (!root || !controls) {
      return
    }

    const radios = Array.from(
      controls.querySelectorAll<HTMLInputElement>('input[type="radio"]')
    )
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)")
    const events = new AbortController()
    let inView = false
    let usingKeyboard = false
    let timer: ReturnType<typeof setTimeout>

    function canAdvance() {
      return (
        !events.signal.aborted &&
        inView &&
        !reducedMotion.matches &&
        !document.hidden &&
        !root?.matches(":hover, :has(:focus-visible)") &&
        !(usingKeyboard && root?.matches(":focus-within"))
      )
    }

    function schedule() {
      clearTimeout(timer)
      if (!canAdvance()) {
        return
      }

      timer = setTimeout(() => {
        if (!canAdvance()) {
          return
        }
        const current = radios.findIndex((radio) => radio.checked)
        radios[(current + 1) % radios.length].click()
        schedule()
      }, 5200)
    }

    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting
      if (inView) {
        setFlowReady(true)
      }
      schedule()
    })
    observer.observe(controls)

    const options = { signal: events.signal }
    root.addEventListener("mouseenter", schedule, options)
    root.addEventListener("mouseleave", schedule, options)
    root.addEventListener("focusin", schedule, options)
    root.addEventListener("focusout", () => queueMicrotask(schedule), options)
    root.addEventListener(
      "keydown",
      () => {
        usingKeyboard = true
        schedule()
      },
      options
    )
    root.addEventListener(
      "pointerdown",
      () => {
        usingKeyboard = false
      },
      options
    )
    document.addEventListener("visibilitychange", schedule, options)
    reducedMotion.addEventListener("change", schedule, options)
    return () => {
      events.abort()
      observer.disconnect()
      clearTimeout(timer)
    }
  }, [])

  return (
    <div
      ref={trace}
      className="group/runtime mt-10 border-t border-rule pt-8"
      data-flow-ready={flowReady || undefined}
      onChange={() => setFlowReady(true)}
    >
      {children}
    </div>
  )
}

export { RuntimeTrace }
