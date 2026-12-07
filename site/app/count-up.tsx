"use client"

import { useEffect, useRef, useState } from "react"

function formatNumber(value: number) {
  return value.toLocaleString("en-US")
}

function CountUp({
  value,
  duration = 850,
  className,
}: {
  value: number
  duration?: number
  className?: string
}) {
  const finalText = formatNumber(value)
  const [display, setDisplay] = useState(finalText)
  const hostRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const node = hostRef.current
    if (!node) {
      return
    }
    if (
      typeof window === "undefined" ||
      typeof IntersectionObserver === "undefined" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return
    }

    let frame = 0
    let started = false

    const start = () => {
      if (started) {
        return
      }
      started = true
      const begin = performance.now()
      const step = (now: number) => {
        const progress = Math.min(1, (now - begin) / duration)
        const eased = 1 - (1 - progress) ** 3
        const current = Math.round(eased * value)
        setDisplay(formatNumber(current))
        if (progress < 1) {
          frame = requestAnimationFrame(step)
        }
      }
      setDisplay("0")
      frame = requestAnimationFrame(step)
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect()
          start()
        }
      },
      { threshold: 0.25 }
    )
    observer.observe(node)

    return () => {
      observer.disconnect()
      if (frame) {
        cancelAnimationFrame(frame)
      }
    }
  }, [value, duration])

  return (
    <span
      ref={hostRef}
      className={`inline-grid align-baseline tabular-nums ${className ?? ""}`}
    >
      <span className="invisible col-start-1 row-start-1" aria-hidden="true">
        {finalText}
      </span>
      <span className="col-start-1 row-start-1" aria-hidden="true">
        {display}
      </span>
      <span className="sr-only">{finalText}</span>
    </span>
  )
}

export { CountUp }
