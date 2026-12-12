import { createGenerator, escapeSelector } from "@unocss/core"
import type { Rule, StringifiedUtil } from "@unocss/core"
import presetMini, { parseColor } from "@unocss/preset-mini"
import type { Theme } from "@unocss/preset-mini"
import { colorToString } from "@unocss/preset-mini/utils"
import type { ValidatedTreeNode } from "@ts0/react"
import {
  classPolicy,
  hostThemeTokens,
  maxElementTokens,
  maxStoryTokens,
  maxTokenLength,
} from "./guest-class-rules"
import { classTokens, splitToken } from "./guest-class-tokens"
import {
  guestFontId,
  guestFontIds,
  guestFonts,
  maxGuestFonts,
} from "./guest-fonts"
import type { GuestFontId } from "./guest-fonts"

const prefix = "guest:"
const scope = ".story-preview"
const options = { scope, minify: true, preflights: false }
const maxCachedTokens = 3 * maxStoryTokens
const guestVariablePrefix = "--guest-var-"
const hostVariables = new Set(hostThemeTokens.values())
const themeColors = Object.fromEntries(
  Array.from(hostThemeTokens, ([token, name]) => [
    token,
    `var(${guestVariablePrefix}${name.slice(2)}, var(${name}))`,
  ])
)
const themeColorValues = new Set(Object.values(themeColors))
const opacitySyntax = /^(?:\d+(?:\.\d*)?|\.\d+)%?$/
const gradientDirections = {
  t: "to top",
  tr: "to top right",
  r: "to right",
  br: "to bottom right",
  b: "to bottom",
  bl: "to bottom left",
  l: "to left",
  tl: "to top left",
} as const

type GradientDirection = keyof typeof gradientDirections

const blurSizes = {
  sm: "4px",
  "": "8px",
  md: "12px",
  lg: "16px",
  xl: "24px",
  "2xl": "40px",
  "3xl": "64px",
} as const

type BlurSize = keyof typeof blurSizes

function withColorOpacity(color: string, opacity: string | undefined) {
  if (!opacity || !opacitySyntax.test(opacity)) {
    return color
  }
  const percent = Math.min(100, Number(opacity.replace(/%$/, "")))
  return `color-mix(in srgb, ${color} ${percent}%, transparent)`
}

function gradientColor(raw: string, theme: Theme) {
  const data = parseColor(raw, theme)
  if (!data) {
    return undefined
  }
  if (data.cssColor) {
    return {
      color: colorToString(data.cssColor, data.alpha ?? undefined),
      transparent: colorToString(data.cssColor, 0),
    }
  }
  if (data.color && /^var\(/i.test(data.color)) {
    return {
      color: withColorOpacity(data.color, data.opacity),
      transparent: "transparent",
    }
  }
  if (data.color === "transparent" || data.color === "currentColor") {
    return { color: data.color, transparent: "transparent" }
  }
  return undefined
}

const extraRules: readonly (readonly [Rule<Theme>[0], Rule<Theme>[1]])[] = [
  ...guestFontIds.map<readonly [Rule<Theme>[0], Rule<Theme>[1]]>((id) => [
    "font-" + id,
    { "font-family": guestFonts[id].family },
  ]),
  ["uppercase", { "text-transform": "uppercase" }],
  ["lowercase", { "text-transform": "lowercase" }],
  ["capitalize", { "text-transform": "capitalize" }],
  ["normal-case", { "text-transform": "none" }],
  ["tabular-nums", { "font-variant-numeric": "tabular-nums" }],
  ["lining-nums", { "font-variant-numeric": "lining-nums" }],
  ["oldstyle-nums", { "font-variant-numeric": "oldstyle-nums" }],
  ["proportional-nums", { "font-variant-numeric": "proportional-nums" }],
  ["normal-nums", { "font-variant-numeric": "normal" }],
  ["list-disc", { "list-style-type": "disc" }],
  ["list-decimal", { "list-style-type": "decimal" }],
  ["list-none", { "list-style-type": "none" }],
  ["list-inside", { "list-style-position": "inside" }],
  ["list-outside", { "list-style-position": "outside" }],
  [
    /^(inline-table|table(?:-(?:caption|cell|column|column-group|footer-group|header-group|row-group|row))?)$/,
    ([, display]) => ({ display }),
  ],
  ["table-auto", { "table-layout": "auto" }],
  ["table-fixed", { "table-layout": "fixed" }],
  ["border-collapse", { "border-collapse": "collapse" }],
  ["border-separate", { "border-collapse": "separate" }],
  ["caption-top", { "caption-side": "top" }],
  ["caption-bottom", { "caption-side": "bottom" }],
  [/^line-clamp-([1-6])$/, ([, lines]) => ({ "line-clamp": lines })],
  [/^columns-([1-3])$/, ([, columns]) => ({ columns })],
  ["break-inside-avoid", { "break-inside": "avoid" }],
  ["bg-clip-border", { "background-clip": "border-box" }],
  ["bg-clip-padding", { "background-clip": "padding-box" }],
  ["bg-clip-content", { "background-clip": "content-box" }],
  [
    "bg-clip-text",
    { "-webkit-background-clip": "text", "background-clip": "text" },
  ],
  [
    "sr-only",
    {
      position: "absolute",
      width: "1px",
      height: "1px",
      padding: "0",
      margin: "-1px",
      overflow: "hidden",
      clip: "rect(0, 0, 0, 0)",
      "white-space": "nowrap",
      "border-width": "0",
    },
  ],
  [
    "not-sr-only",
    {
      position: "static",
      width: "auto",
      height: "auto",
      padding: "0",
      margin: "0",
      overflow: "visible",
      clip: "auto",
      "white-space": "normal",
    },
  ],
  ["blur-none", { filter: "none" }],
  [
    /^blur(?:-(sm|md|lg|xl|2xl|3xl))?$/,
    ([, size = ""]) => ({ filter: `blur(${blurSizes[size as BlurSize]})` }),
  ],
  [
    "backdrop-blur-none",
    { "-webkit-backdrop-filter": "none", "backdrop-filter": "none" },
  ],
  [
    /^backdrop-blur(?:-(sm|md|lg|xl|2xl|3xl))?$/,
    ([, size = ""]) => {
      const value = `blur(${blurSizes[size as BlurSize]})`
      return { "-webkit-backdrop-filter": value, "backdrop-filter": value }
    },
  ],
  [
    /^mix-blend-(normal|multiply|screen|overlay|darken|lighten|color-dodge|color-burn|hard-light|soft-light|difference|exclusion|hue|saturation|color|luminosity|plus-darker|plus-lighter)$/,
    ([, mode]) => ({ "mix-blend-mode": mode }),
  ],
  [
    /^bg-gradient-to-(t|tr|r|br|b|bl|l|tl)$/,
    ([, direction]) => ({
      "background-image": `linear-gradient(${gradientDirections[direction as GradientDirection]}, var(--guest-gradient-stops, transparent, var(--guest-gradient-to, transparent)))`,
    }),
  ],
  [
    /^from-(.+)$/,
    ([, raw], { theme }) => {
      const stop = gradientColor(raw, theme)
      if (!stop) {
        return undefined
      }
      return {
        "--guest-gradient-from": stop.color,
        "--guest-gradient-to": stop.transparent,
        "--guest-gradient-stops":
          "var(--guest-gradient-from), var(--guest-gradient-to)",
      }
    },
  ],
  [
    /^via-(.+)$/,
    ([, raw], { theme }) => {
      const stop = gradientColor(raw, theme)
      if (!stop) {
        return undefined
      }
      return {
        "--guest-gradient-to": stop.transparent,
        "--guest-gradient-stops": `var(--guest-gradient-from, transparent), ${stop.color}, var(--guest-gradient-to)`,
      }
    },
  ],
  [
    /^to-(.+)$/,
    ([, raw], { theme }) => {
      const stop = gradientColor(raw, theme)
      if (!stop) {
        return undefined
      }
      return {
        "--guest-gradient-to": stop.color,
      }
    },
  ],
]

const variants =
  /^(?:(?:max-)?(?:sm|md|lg|xl|2xl)|@sm|@md|@lg|@xl|dark|print|hover|focus|focus-visible|focus-within|active|disabled|open|first|last|first-of-type|last-of-type|odd|even|selection|first-letter|first-line|marker)$/
const utilitySyntax =
  /^(?:@container|[a-z0-9][a-z0-9./%-]*|(?:[a-z0-9][a-z0-9-]*-)?\[[a-z0-9%#.,/_:+*'"()&=-]+\](?:\/[0-9]+)?)$/i
const forbiddenFunction =
  /\b(?:url|(?:-webkit-)?image-set|src|env|attr|image|cross-fade|element|paint)\s*\(/i
const forbiddenOutput =
  /@(?:import|font-face|keyframes|property|layer)\b|(?:^|;)\s*(?!--)(?:-(?:webkit|moz|ms|o)-)?(?:animation(?:-[\w-]+)?|[\w-]*timeline[\w-]*|view-transition-name|anchor-name|container-name)\s*:/i
const customPropertyName = /^--[\w-]+$/
const guestVariableName = /^--guest-(?!var-$)[\w-]+$/
const arbitraryValueParts =
  /"[^"]*"|'[^']*'|(?<![a-z0-9-])var\((?:_*(--[\w-]+)(?=[,)])|)|--|[()]/gi

type Issue = { reason: string; hint: string }

const unknown: Issue = {
  reason: "Unknown utility",
  hint: "use a supported utility or an arbitrary property in the form [property:value]",
}
const resources: Issue = {
  reason: "Forbidden function",
  hint: classPolicy.functions,
}
const invalidCustomProperty: Issue = {
  reason: "Invalid custom property",
  hint: classPolicy.customProperty,
}
const unsafeOutput: Issue = {
  reason: "Forbidden CSS output",
  hint: classPolicy.output,
}

class InvalidClass extends Error {
  constructor(issues: ReadonlyMap<string, Issue>) {
    const groups = new Map<string, string[]>()
    for (const [token, issue] of Array.from(issues).slice(0, 5)) {
      const label = JSON.stringify(
        token.length > maxTokenLength
          ? token.slice(0, maxTokenLength) + "…"
          : token
      )
      const entries = groups.get(issue.reason) ?? []
      entries.push(`  ${label}: ${issue.hint}`)
      groups.set(issue.reason, entries)
    }
    const lines = Array.from(groups, ([reason, entries]) =>
      [`${reason}:`, ...entries].join("\n")
    )
    if (issues.size > 5) {
      lines.push(`… and ${issues.size - 5} more rejected.`)
    }
    super(lines.join("\n"))
  }
}

function prefixedToken(token: string) {
  const { signEnd } = splitToken(token)
  return token.slice(0, signEnd) + prefix + token.slice(signEnd)
}

function prefixedClasses(className: string | undefined) {
  return className === undefined
    ? undefined
    : classTokens(className).map(prefixedToken).join(" ")
}

function balancedValue(value: string) {
  let quote = ""
  let depth = 0
  for (const character of value) {
    if (quote) {
      if (character === quote) {
        quote = ""
      }
    } else if (character === "'" || character === '"') {
      quote = character
    } else if (character === "(") {
      depth++
    } else if (character === ")" && --depth < 0) {
      return false
    }
  }
  return quote === "" && depth === 0
}

function namespaceArbitraryValue(value: string, declaration: boolean) {
  let property = ""
  if (declaration && value.startsWith("--")) {
    const separator = value.indexOf(":")
    const name = value.slice(0, separator)
    if (separator < 0 || !customPropertyName.test(name)) {
      return undefined
    }
    property = guestVariablePrefix + name.slice(2) + ":"
    value = value.slice(separator + 1)
  }

  const hostFallbacks: boolean[] = []
  let invalid = false
  const rewritten = value.replace(
    arbitraryValueParts,
    (part, name?: string) => {
      if (name !== undefined) {
        // UnoCSS decodes unescaped underscores in bracket values as spaces.
        const guestName =
          guestVariablePrefix + name.slice(2).replaceAll("_", "\\_")
        const hostFallback = hostVariables.has(name)
        hostFallbacks.push(hostFallback)
        return hostFallback
          ? `var(${guestName},_var(${name}`
          : `var(${guestName}`
      }
      if (part === "--" || part.toLowerCase() === "var(") {
        invalid = true
      } else if (part === "(") {
        hostFallbacks.push(false)
      } else if (part === ")" && hostFallbacks.pop()) {
        return "))"
      }
      return part
    }
  )
  return invalid ? undefined : property + rewritten
}

function namespaceArbitraryToken(token: string) {
  const open = token.indexOf("[")
  if (open < 0) {
    return token
  }
  const close = token.lastIndexOf("]")
  const value = namespaceArbitraryValue(
    token.slice(open + 1, close),
    splitToken(token).utility.startsWith("[")
  )
  return value === undefined
    ? undefined
    : token.slice(0, open + 1) + value + token.slice(close)
}

function syntaxIssue(token: string): Issue | undefined {
  if (token.length > maxTokenLength) {
    return {
      reason: "Limits",
      hint: `use at most ${maxTokenLength} characters per token`,
    }
  }
  if (token.includes("!")) {
    return { reason: "Important modifier", hint: classPolicy.important }
  }
  if (/\[[^\]]*\]:/.test(token)) {
    return { reason: "Arbitrary variant", hint: classPolicy.variant }
  }
  const { start, signEnd, utility } = splitToken(token)
  const bracket = utility.indexOf("[")
  const value = utility.slice(bracket + 1, utility.lastIndexOf("]"))
  if (
    (bracket < 0 && /[()]/.test(utility)) ||
    /:\(/.test(token.slice(0, start))
  ) {
    return { reason: "Variant group", hint: classPolicy.syntax }
  }
  if (
    !utilitySyntax.test(token.slice(signEnd)) ||
    (bracket >= 0 && (!balancedValue(value) || /\/\*|\*\//.test(value)))
  ) {
    return { reason: "Invalid class syntax", hint: classPolicy.syntax }
  }
  if (
    start > 0 &&
    !token
      .slice(0, start - 1)
      .split(":")
      .every((variant) => variants.test(variant))
  ) {
    return { reason: "Unsupported variant", hint: classPolicy.variant }
  }
  if (bracket >= 0) {
    if (forbiddenFunction.test(value)) {
      return resources
    }
    if (namespaceArbitraryToken(token) === undefined) {
      return invalidCustomProperty
    }
  }
  if (utility.startsWith("font-[")) {
    return unsafeOutput
  }
}

function outputIssue(
  token: string,
  rules: readonly StringifiedUtil[]
): Issue | undefined {
  const selectorClass = "." + escapeSelector(prefixedToken(token))
  const arbitrary = token.includes("[")
  const arbitraryDeclaration =
    arbitrary && splitToken(token).utility.startsWith("[")
  for (const [, selector, body, parent, meta] of rules) {
    if (forbiddenFunction.test(body)) {
      return resources
    }
    if (
      !selector?.includes(selectorClass) ||
      meta?.noScope ||
      (meta?.layer && meta.layer !== "default") ||
      (parent && !/^@(?:media|container|supports)\b/.test(parent)) ||
      forbiddenOutput.test(body) ||
      (arbitrary && /(?:^|;)\s*font(?:-family)?\s*:/i.test(body))
    ) {
      return unsafeOutput
    }
    // Preset utilities may compose their own variables (opacity, shadows, stops).
    // A guest-authored declaration may only write to its own namespace.
    for (const [, name] of body.matchAll(/(?:^|;)\s*(--[^:;\s]*)\s*:/g)) {
      if (
        !guestVariableName.test(name) ||
        (arbitraryDeclaration && !name.startsWith(guestVariablePrefix))
      ) {
        return unsafeOutput
      }
    }
    for (const [, argument] of body.matchAll(
      /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|(?<![\w-])var\s*\(([^,)]*)/gi
    )) {
      if (argument === undefined) {
        continue
      }
      const name = argument.trim()
      if (
        !hostVariables.has(name) &&
        (!guestVariableName.test(name) ||
          (arbitraryDeclaration && !name.startsWith(guestVariablePrefix)))
      ) {
        return unsafeOutput
      }
    }
  }
}

function collectTokens(tree: ValidatedTreeNode) {
  const tokens = new Set<string>()
  const issues = new Map<string, Issue>()
  function walk(node: ValidatedTreeNode) {
    if (node === null || typeof node === "string") {
      return
    }
    if (typeof node.props.className === "string") {
      classTokens(node.props.className).forEach((token, index) => {
        if (index >= maxElementTokens) {
          issues.set(token, {
            reason: "Limits",
            hint: `use at most ${maxElementTokens} tokens on one element`,
          })
        }
        tokens.add(token)
      })
    }
    node.children.forEach(walk)
  }
  walk(tree)
  return { tokens, issues }
}

function makeGenerator() {
  return createGenerator({
    theme: { colors: themeColors },
    // Preprocessing changes the matched utility and retains the original selector.
    preprocess: (token) => namespaceArbitraryToken(token) ?? "",
    variants: [
      (matcher) => {
        const opacity = matcher.slice(matcher.lastIndexOf("/") + 1)
        if (!matcher.includes("/") || !opacitySyntax.test(opacity)) {
          return undefined
        }
        return {
          body: (entries) =>
            entries.map(([name, value]) => [
              name,
              typeof value === "string" && themeColorValues.has(value)
                ? withColorOpacity(value, opacity)
                : value,
            ]),
        }
      },
    ],
    presets: [
      presetMini({
        prefix,
        variablePrefix: "guest-",
        preflight: false,
        dark: "media",
      }),
    ],
    // Fresh meta per rule: UnoCSS writes each rule's sort index onto meta.
    rules: extraRules.map(
      ([matcher, body]) => [matcher, body, { prefix }] as Rule<Theme>
    ),
  })
}

async function createGuestCss() {
  let generator = await makeGenerator()
  const verdicts = new Map<string, Issue | null>()
  let last = { key: "", css: "" }
  return async function validateClasses(tree: ValidatedTreeNode) {
    const { tokens, issues } = collectTokens(tree)
    const all = Array.from(tokens)
    const active = all.slice(0, maxStoryTokens)
    for (const token of all.slice(maxStoryTokens)) {
      issues.set(token, {
        reason: "Limits",
        hint: `use at most ${maxStoryTokens} distinct tokens in one story`,
      })
    }
    const key = active.slice().sort().join(" ")
    if (issues.size === 0 && last.key === key) {
      return last.css
    }
    if (
      verdicts.size + active.filter((token) => !verdicts.has(token)).length >
      maxCachedTokens
    ) {
      verdicts.clear()
      generator = await makeGenerator()
    }
    const candidates = new Map<string, string>()
    const fonts = new Set<GuestFontId>()
    for (const token of active) {
      if (issues.has(token)) {
        continue
      }
      if (!verdicts.has(token)) {
        const issue = syntaxIssue(token)
        if (issue) {
          verdicts.set(token, issue)
        }
      }
      const issue = verdicts.get(token)
      if (issue) {
        issues.set(token, issue)
        continue
      }
      const font = guestFontId(splitToken(token).utility)
      if (font !== undefined && !fonts.has(font)) {
        if (fonts.size === maxGuestFonts) {
          issues.set(token, {
            reason: "Limits",
            hint: `use at most ${maxGuestFonts} curated fonts in one story`,
          })
          continue
        }
        fonts.add(font)
      }
      candidates.set(prefixedToken(token), token)
    }
    // UnoCSS caches CSS per token. Batch assembly preserves its rule and breakpoint order.
    const result = await generator.generate(new Set(candidates.keys()), {
      ...options,
      extendedInfo: true,
    })
    for (const [candidate, token] of candidates) {
      if (!verdicts.has(token)) {
        const matched = result.matched.get(candidate)
        const issue = matched ? outputIssue(token, matched.data) : unknown
        verdicts.set(token, issue ?? null)
        if (issue) {
          issues.set(token, issue)
        }
      }
    }
    if (issues.size > 0) {
      const orderedIssues = new Map<string, Issue>()
      for (const token of tokens) {
        const issue = issues.get(token)
        if (issue) {
          orderedIssues.set(token, issue)
        }
      }
      throw new InvalidClass(orderedIssues)
    }
    last = { key, css: result.css }
    return result.css
  }
}

export { createGuestCss, InvalidClass, prefixedClasses }
