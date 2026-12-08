"use client"

import { useEffect, useRef, useState } from "react"
import { Copy } from "pixelarticons/react/Copy.js"
import { Moon } from "pixelarticons/react/Moon.js"
import { Refresh } from "pixelarticons/react/Refresh.js"
import { Sun } from "pixelarticons/react/Sun.js"

function ThemeToggle() {
  const [dark, setDark] = useState(false)
  useEffect(() => {
    const query = matchMedia("(prefers-color-scheme: dark)")
    const apply = () => {
      const theme = document.documentElement.dataset.theme
      setDark(theme ? theme === "dark" : query.matches)
    }
    apply()
    query.addEventListener("change", apply)
    return () => query.removeEventListener("change", apply)
  }, [])
  const ThemeIcon = dark ? Sun : Moon
  return (
    <button
      type="button"
      className="grid size-10 cursor-pointer place-items-center border border-rule bg-paper text-ink transition-colors hover:bg-shade"
      aria-label={dark ? "Use light theme" : "Use dark theme"}
      title={dark ? "Use light theme" : "Use dark theme"}
      onClick={() => {
        const theme = dark ? "light" : "dark"
        document.documentElement.dataset.theme = theme
        try {
          localStorage.setItem("ts0-theme", theme)
        } catch {}
        setDark(!dark)
      }}
    >
      <ThemeIcon aria-hidden="true" className="size-[17px]" />
    </button>
  )
}

function Install() {
  const command = "pnpm add @ts0/core"
  const commandRef = useRef<HTMLElement>(null)
  const [message, setMessage] = useState("")
  useEffect(() => {
    if (!message) {
      return
    }
    const timer = setTimeout(() => setMessage(""), 2200)
    return () => clearTimeout(timer)
  }, [message])
  return (
    <div className="inline-flex min-h-11 items-center gap-2 border border-rule bg-paper pl-3.5 text-ink focus-within:border-ink hover:border-ink">
      <code className="select-all text-[12px]" ref={commandRef}>
        {command}
      </code>
      <button
        type="button"
        aria-label={`Copy ${command}`}
        className="grid min-h-11 min-w-11 cursor-pointer place-items-center px-2 text-[11px]"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(command)
            setMessage("Copied")
          } catch {
            const selection = window.getSelection()
            if (selection && commandRef.current) {
              const range = document.createRange()
              range.selectNodeContents(commandRef.current)
              selection.removeAllRanges()
              selection.addRange(range)
              setMessage("Command selected")
            }
          }
        }}
      >
        <span aria-live="polite">
          {message || (
            <Copy aria-hidden="true" className="size-3.5 text-muted" />
          )}
        </span>
      </button>
    </div>
  )
}
function RestartButton({
  label,
  onClick,
}: {
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="hidden size-10 shrink-0 cursor-pointer place-items-center border border-rule bg-paper text-ink hover:border-accent hover:text-accent [@media(scripting:enabled)]:grid"
    >
      <Refresh aria-hidden="true" className="size-4" />
    </button>
  )
}

export { Install, RestartButton, ThemeToggle }
