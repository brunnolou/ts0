import type { ValidatedTreeNode } from "@ts0/react"
import { compile } from "tailwindcss"

/*
 * Guest views style themselves with Tailwind classes that the host never saw
 * at build time. This compiles only the guest's own utility candidates, after
 * an allowlist check, into one adopted stylesheet. The host stylesheet already
 * ships Preflight, so the guest sheet holds the theme variables it uses and
 * its utilities, never a second Preflight.
 */

const maxClassesPerElement = 64
const maxClasses = 1024
const maxClassNameLength = 2048
const maxTokenLength = 96
const maxCssBytes = 256 * 1024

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
  "invalid",
  "placeholder-shown",
  "read-only",
  "first",
  "last",
  "odd",
  "even",
  "empty",
]
// The shadcn data-state variants that the host theme declares below.
const dataStates = [
  "data-open",
  "data-closed",
  "data-checked",
  "data-unchecked",
  "data-selected",
  "data-disabled",
  "data-active",
  "data-horizontal",
  "data-vertical",
]
const variants: ReadonlySet<string> = new Set([
  ...screens,
  ...screens.map((screen) => "max-" + screen),
  ...screens.map((screen) => "@" + screen),
  ...states,
  ...states.map((state) => "group-" + state),
  ...states.map((state) => "peer-" + state),
  ...dataStates,
  ...dataStates.map((state) => "group-" + state),
  "dark",
  "motion-safe",
  "motion-reduce",
  "before",
  "after",
  "placeholder",
  "selection",
  "marker",
])
const utility = /^-?@?[a-z][a-z0-9.-]*(?:\/[a-z0-9.-]+)?!?$/
const bracketUtility =
  /^-?[a-z][a-z0-9-]*-\[(?:#[a-f\d]{3,4}|#[a-f\d]{6}|#[a-f\d]{8}|-?\d+(?:\.\d+)?(?:px|rem|em|ch|vw|vh|dvh|svh|%|deg|ms|s)?)\](?:\/\d+)?!?$/i

class GuestClassError extends Error {}

function unsupported(token: string): never {
  throw new GuestClassError(
    `Unsupported Tailwind class "${token.slice(0, maxTokenLength)}".`
  )
}

function collectClassName(className: string, classes: Set<string>) {
  if (className.length > maxClassNameLength) {
    throw new GuestClassError(
      `className exceeds ${maxClassNameLength} characters.`
    )
  }
  const tokens = className.split(/[ \t\r\n\f]+/).filter(Boolean)
  if (tokens.length > maxClassesPerElement) {
    throw new GuestClassError(
      `An element may use up to ${maxClassesPerElement} Tailwind classes.`
    )
  }
  for (const token of tokens) {
    if (classes.has(token)) {
      continue
    }
    const parts = token.split(":")
    const name = parts.pop()!
    if (
      token.length > maxTokenLength ||
      parts.length > 3 ||
      parts.some((variant) => !variants.has(variant)) ||
      !(utility.test(name) || bracketUtility.test(name)) ||
      // A bare six-digit run is a hex color outside brackets.
      /\d{6}/.test(name.replace(/\[#[\da-f]+\]/gi, ""))
    ) {
      unsupported(token)
    }
    classes.add(token)
    if (classes.size > maxClasses) {
      throw new GuestClassError(
        `A view may use up to ${maxClasses} distinct Tailwind classes.`
      )
    }
  }
}

/**
 * Every `className` token in a validated tree, checked against the guest
 * allowlist. Throws on the first unsupported token or exceeded bound.
 */
function collectTreeClasses(tree: ValidatedTreeNode): Set<string> {
  const classes = new Set<string>()
  const pending: ValidatedTreeNode[] = [tree]
  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    if (node === null || typeof node === "string") {
      continue
    }
    const { className } = node.props
    if (typeof className === "string") {
      collectClassName(className, classes)
    }
    for (const child of node.children) {
      pending.push(child)
    }
  }
  return classes
}

/** Check a candidate without compiling or modifying the session stylesheet. */
function checkGuestStyles(tree: ValidatedTreeNode) {
  try {
    collectTreeClasses(tree)
    return ""
  } catch (error) {
    if (!(error instanceof GuestClassError)) {
      throw error
    }
    return {
      code: "GUEST_STYLE",
      message: `${error.message} Nothing was saved. Use supported utilities and retry.`,
    }
  }
}

// The host's design tokens. Guest utilities resolve to the same variables
// that `globals.css` defines on :root.
const ghTokens = [
  "canvas",
  "subtle",
  "inset",
  "control",
  "control-hover",
  "border",
  "border-muted",
  "fg",
  "fg-muted",
  "success",
  "success-hover",
  "success-fg",
  "accent",
  "accent-fg",
  "danger",
  "danger-fg",
  "attention",
  "attention-fg",
  "done",
  "done-fg",
  "underline",
  "diff-add",
  "diff-add-gutter",
  "diff-add-fg",
  "diff-del",
  "diff-del-gutter",
  "diff-del-fg",
  "diff-hunk",
  "diff-hunk-fg",
]
const semanticTokens = [
  "background",
  "foreground",
  "card",
  "card-foreground",
  "popover",
  "popover-foreground",
  "primary",
  "primary-foreground",
  "secondary",
  "secondary-foreground",
  "muted",
  "muted-foreground",
  "accent",
  "accent-foreground",
  "destructive",
  "border",
  "input",
  "ring",
]

const dataStateSelectors: Readonly<Record<string, string>> = {
  "data-open":
    '&:where([data-state="open"]), &:where([data-open]:not([data-open="false"]))',
  "data-closed":
    '&:where([data-state="closed"]), &:where([data-closed]:not([data-closed="false"]))',
  "data-checked":
    '&:where([data-state="checked"]), &:where([data-checked]:not([data-checked="false"]))',
  "data-unchecked":
    '&:where([data-state="unchecked"]), &:where([data-unchecked]:not([data-unchecked="false"]))',
  "data-selected": '&:where([data-selected="true"])',
  "data-disabled":
    '&:where([data-disabled="true"]), &:where([data-disabled]:not([data-disabled="false"]))',
  "data-active":
    '&:where([data-state="active"]), &:where([data-active]:not([data-active="false"]))',
  "data-horizontal": '&:where([data-orientation="horizontal"])',
  "data-vertical": '&:where([data-orientation="vertical"])',
}

const guestStylesheet = [
  "@layer theme, utilities;",
  '@import "tailwindcss/theme.css" layer(theme);',
  '@import "tailwindcss/utilities.css" layer(utilities);',
  "@custom-variant dark (&:is(.dark *));",
  ...dataStates.map(
    (state) =>
      `@custom-variant ${state} { ${dataStateSelectors[state]} { @slot; } }`
  ),
  "@theme inline {",
  "  --font-sans: var(--font-gh-sans);",
  "  --font-mono: var(--font-gh-mono);",
  "  --radius-sm: 4px;",
  "  --radius-md: var(--radius);",
  "  --radius-lg: var(--radius);",
  "  --radius-xl: var(--radius);",
  "  --radius-2xl: 8px;",
  "  --radius-4xl: 9999px;",
  ...semanticTokens.map((name) => `  --color-${name}: var(--${name});`),
  ...ghTokens.map((name) => `  --color-gh-${name}: var(--gh-${name});`),
  "}",
].join("\n")

type GuestTailwindOptions = {
  /**
   * Resolves to the text of `tailwindcss/theme.css`. The guest sheet emits
   * only the theme variables its utilities use.
   */
  readonly loadTheme: () => Promise<string>
  /** Defaults to the global document. Without one, `apply` does nothing. */
  readonly doc?: Document
}

type GuestTailwind = {
  /** Compile the tree's classes and attach them. Resolves to the full CSS. */
  apply(tree: ValidatedTreeNode): Promise<string>
  detach(): void
}

function createGuestTailwind({
  loadTheme,
  doc = typeof document === "undefined" ? undefined : document,
}: GuestTailwindOptions): GuestTailwind {
  let compiler: ReturnType<typeof compile> | undefined
  const compiled = new Set<string>()
  let css = ""
  let sheet: CSSStyleSheet | undefined
  let attached = false

  function load() {
    compiler ??= compile(guestStylesheet, {
      async loadStylesheet(id, base) {
        if (id === "tailwindcss/theme.css") {
          return { path: id, base, content: await loadTheme() }
        }
        if (id === "tailwindcss/utilities.css") {
          return { path: id, base, content: "@tailwind utilities;" }
        }
        throw new Error(`The guest stylesheet cannot import "${id}".`)
      },
    })
    return compiler
  }

  function detach() {
    if (doc && sheet && attached) {
      doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter(
        (entry) => entry !== sheet
      )
      attached = false
    }
  }

  async function apply(tree: ValidatedTreeNode) {
    if (doc === undefined) {
      return ""
    }
    const classes = collectTreeClasses(tree)
    if (classes.size === 0) {
      detach()
      return ""
    }
    const fresh = [...classes].filter((token) => !compiled.has(token))
    // Tailwind keeps every compiled rule. Bound what accumulates across edits.
    if (compiled.size + fresh.length > maxClasses) {
      throw new Error(
        `A session may compile up to ${maxClasses} distinct Tailwind classes.`
      )
    }
    if (fresh.length > 0) {
      const next = (await load()).build(fresh)
      if (next.length > maxCssBytes) {
        throw new Error("The generated Tailwind stylesheet exceeds 256 KiB.")
      }
      fresh.forEach((token) => compiled.add(token))
      css = next
      const Sheet = doc.defaultView?.CSSStyleSheet ?? CSSStyleSheet
      sheet ??= new Sheet()
      sheet.replaceSync(css)
    }
    if (!attached && sheet) {
      doc.adoptedStyleSheets = [...(doc.adoptedStyleSheets ?? []), sheet]
      attached = true
    }
    return css
  }

  return { apply, detach }
}

export { checkGuestStyles, collectTreeClasses, createGuestTailwind }
export type { GuestTailwind, GuestTailwindOptions }
