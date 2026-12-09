"use client"

import { useEffect, useMemo, useRef, useState } from "react"

function numberFormat(decimals: number) {
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
}

function AnimatedNumber({
  value,
  from = 0,
  decimals = 0,
  suffix = "",
  duration = 850,
}: {
  value: number
  from?: number
  decimals?: number
  suffix?: string
  duration?: number
}) {
  const format = useMemo(() => numberFormat(decimals), [decimals])
  const [display, setDisplay] = useState<string | null>(null)
  const hostRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const node = hostRef.current
    if (
      !node ||
      value === from ||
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
        const progress = Math.max(0, (now - begin) / duration)
        if (progress >= 1) {
          setDisplay(null)
          return
        }
        const fraction = from > value ? progress : 1 - (1 - progress) ** 3
        setDisplay(format.format(from + (value - from) * fraction))
        frame = requestAnimationFrame(step)
      }
      setDisplay(format.format(from))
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
  }, [value, from, format, duration])

  return (
    <span ref={hostRef} className="relative inline-block whitespace-nowrap">
      <span
        className={
          display === null ? undefined : "opacity-0 motion-reduce:opacity-100"
        }
      >
        {format.format(value)}
        {suffix}
      </span>
      {display !== null && (
        <span
          aria-hidden="true"
          className="absolute inset-0 motion-reduce:hidden"
        >
          {display}
          {suffix}
        </span>
      )}
    </span>
  )
}

export { AnimatedNumber }
