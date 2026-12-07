import { createGenerator, escapeSelector } from "@unocss/core"
import type { Rule, StringifiedUtil } from "@unocss/core"
import presetMini from "@unocss/preset-mini"
import type { ValidatedTreeNode } from "@ts0/react"
import {
  classPolicy,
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
const prefixMeta = { prefix }
const maxCachedTokens = 3 * maxStoryTokens
const extraRules: Rule[] = [
  ...guestFontIds.map<Rule>((id) => [
    "font-" + id,
    { "font-family": guestFonts[id].family },
    prefixMeta,
  ]),
  ["uppercase", { "text-transform": "uppercase" }, prefixMeta],
  ["lowercase", { "text-transform": "lowercase" }, prefixMeta],
  ["capitalize", { "text-transform": "capitalize" }, prefixMeta],
  ["normal-case", { "text-transform": "none" }, prefixMeta],
  ["tabular-nums", { "font-variant-numeric": "tabular-nums" }, prefixMeta],
  ["lining-nums", { "font-variant-numeric": "lining-nums" }, prefixMeta],
  ["oldstyle-nums", { "font-variant-numeric": "oldstyle-nums" }, prefixMeta],
  [
    "proportional-nums",
    { "font-variant-numeric": "proportional-nums" },
    prefixMeta,
  ],
  ["normal-nums", { "font-variant-numeric": "normal" }, prefixMeta],
  ["list-disc", { "list-style-type": "disc" }, prefixMeta],
  ["list-decimal", { "list-style-type": "decimal" }, prefixMeta],
  ["list-none", { "list-style-type": "none" }, prefixMeta],
  ["list-inside", { "list-style-position": "inside" }, prefixMeta],
  ["list-outside", { "list-style-position": "outside" }, prefixMeta],
  [
    /^line-clamp-([1-6])$/,
    ([, lines]) => ({ "line-clamp": lines }),
    prefixMeta,
  ],
  [/^columns-([1-3])$/, ([, columns]) => ({ columns }), prefixMeta],
  ["break-inside-avoid", { "break-inside": "avoid" }, prefixMeta],
]

const variants =
  /^(?:sm|md|lg|xl|2xl|@sm|@md|@lg|@xl|dark|hover|focus|focus-visible|focus-within|active|disabled|first|last|first-of-type|last-of-type|odd|even)$/
const utilitySyntax =
  /^(?:@container|[a-z0-9][a-z0-9./%-]*|(?:[a-z0-9][a-z0-9-]*-)?\[[a-z0-9%#.,/_:+*'"()&=-]+\](?:\/[0-9]+)?)$/i
const forbiddenFunction =
  /\b(?:url|(?:-webkit-)?image-set|src|env|attr|image|cross-fade|element|paint|(?:linear|radial|conic)-gradient)\s*\(/i
const forbiddenOutput =
  /@(?:import|font-face|keyframes|property|layer)\b|(?:^|;)\s*(?:animation(?:-[\w-]+)?|(?:scroll-|view-)?timeline(?:-[\w-]+)?|view-transition-name|anchor-name|container-name)\s*:/i

type Issue = { reason: string; hint: string }

const unknown: Issue = {
  reason: "Unknown utility",
  hint: "use a supported utility",
}
const resources: Issue = {
  reason: "Forbidden function",
  hint: classPolicy.functions,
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
  if (token.includes("[--")) {
    return {
      reason: "Arbitrary custom property",
      hint: classPolicy.customProperty,
    }
  }
  const { start, signEnd, utility } = splitToken(token)
  const value = utility.slice(
    utility.indexOf("[") + 1,
    utility.lastIndexOf("]")
  )
  if ((!utility.includes("[") && /[()]/.test(utility)) || /:\(/.test(token)) {
    return { reason: "Variant group", hint: classPolicy.syntax }
  }
  if (
    !utilitySyntax.test(token.slice(signEnd)) ||
    (utility.includes("[") &&
      (!balancedValue(value) || /\/\*|\*\//.test(value)))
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
  if (utility.includes("[") && /--|\bvar\s*\(/i.test(value)) {
    return resources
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
  for (const [, selector, body, parent, meta] of rules) {
    if (forbiddenFunction.test(body)) {
      return resources
    }
    if (
      !selector?.includes(selectorClass) ||
      meta?.noScope ||
      (meta?.layer && meta.layer !== "default") ||
      (parent && !/^@(?:media|container|supports)\b/.test(parent)) ||
      forbiddenOutput.test(body)
    ) {
      return unsafeOutput
    }
    if (token.includes("[") && /(?:^|;)font(?:-family)?:/i.test(body)) {
      return unsafeOutput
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
    presets: [
      presetMini({
        prefix,
        variablePrefix: "guest-",
        preflight: false,
        dark: "media",
      }),
    ],
    rules: extraRules,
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
