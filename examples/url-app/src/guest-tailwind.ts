import { compile } from "tailwindcss"
import stylesheet from "tailwindcss/index.css?raw"

const screens = ["sm", "md", "lg", "xl", "2xl"]
const states = [
  "hover",
  "focus",
  "focus-visible",
  "focus-within",
  "active",
  "disabled",
  "enabled",
  "checked",
  "open",
  "required",
  "valid",
  "invalid",
  "placeholder-shown",
  "read-only",
  "first",
  "last",
  "odd",
  "even",
  "empty",
]
const variants = new Set([
  ...screens,
  ...screens.map((s) => "max-" + s),
  ...screens.map((s) => "@" + s),
  ...states,
  ...states.map((s) => "group-" + s),
  ...states.map((s) => "peer-" + s),
  "dark",
  "print",
  "portrait",
  "landscape",
  "ltr",
  "rtl",
  "motion-safe",
  "motion-reduce",
  "contrast-more",
  "contrast-less",
  "before",
  "after",
  "placeholder",
  "selection",
  "first-line",
  "first-letter",
  "marker",
])
const utility = /^-?@?[a-z][a-z0-9.-]*(?:\/[a-z0-9.-]+)?!?$/
const bracketUtility =
  /^-?[a-z][a-z0-9-]*-\[(?:#[a-f\d]{3,4}|#[a-f\d]{6}|#[a-f\d]{8}|-?\d+(?:\.\d+)?(?:px|rem|em|ch|vw|vh|dvh|svh|%|deg|ms|s)?)\](?:\/\d+)?!?$/i
const maxClasses = 512

function collectClasses(className: string, classes: Set<string>) {
  if (className.length > 2048) {
    throw new Error("className exceeds 2048 characters.")
  }
  const tokens = className.split(/[ \t\r\n\f]+/).filter(Boolean)
  if (tokens.length > 64) {
    throw new Error("An element may use up to 64 Tailwind classes.")
  }
  for (const token of tokens) {
    if (classes.has(token)) {
      continue
    }
    const parts = token.split(":")
    const name = parts.pop()!
    if (
      token.length > 96 ||
      parts.length > 3 ||
      parts.some((v) => !variants.has(v)) ||
      !(utility.test(name) || bracketUtility.test(name)) ||
      /\d{6}/.test(name.replace(/\[#[\da-f]+\]/gi, ""))
    ) {
      throw new Error(`Unsupported Tailwind class "${token.slice(0, 96)}".`)
    }
    classes.add(token)
    if (classes.size > maxClasses) {
      throw new Error("A page may use up to 512 distinct Tailwind classes.")
    }
  }
}

async function createGuestTailwind(doc: Document) {
  // The trusted stylesheet includes Tailwind's theme, Preflight and utilities.
  // Guest strings are passed only as utility candidates to the compiler.
  const compiler = await compile(stylesheet)
  const compiled = new Set<string>()
  let sheet: CSSStyleSheet | undefined
  let attached = false

  function detach() {
    if (attached) {
      doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((s) => s !== sheet)
      attached = false
    }
  }

  function apply(classes: Set<string>) {
    if (!classes.size) {
      detach()
      return
    }

    const fresh = [...classes].filter((token) => !compiled.has(token))
    // Tailwind keeps previously compiled rules. Bound accumulation across actions.
    if (compiled.size + fresh.length > maxClasses) {
      throw new Error(
        "A program may generate up to 512 distinct Tailwind classes."
      )
    }
    if (fresh.length) {
      fresh.forEach((token) => compiled.add(token))
      const css = compiler.build(fresh)
      if (css.length > 256 * 1024) {
        throw new Error("The generated Tailwind stylesheet exceeds 256 KiB.")
      }
      sheet ??= new CSSStyleSheet()
      sheet.replaceSync(css)
    }
    if (!attached && sheet) {
      doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet]
      attached = true
    }
  }
  return { apply, detach }
}

type GuestTailwind = Awaited<ReturnType<typeof createGuestTailwind>>

export { collectClasses, createGuestTailwind }
export type { GuestTailwind }
