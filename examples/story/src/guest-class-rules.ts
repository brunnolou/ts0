import { guestFontIds, guestFonts, maxGuestFonts } from "./guest-fonts.ts"

const maxTokenLength = 128
const maxElementTokens = 48
const maxStoryTokens = 512

const hostThemeTokens = new Map([
  ["paper", "--paper"],
  ["desk", "--desk"],
  ["ink", "--ink"],
  ["muted", "--muted"],
  ["rule", "--rule"],
  ["accent", "--accent"],
  ["accent-wash", "--accent-wash"],
])

const classPolicy = {
  variant: "use named responsive or state variants only",
  customProperty:
    "use a name containing letters, digits, hyphens or underscores after --, as in [--brand:#0f766e] and text-[var(--brand)]",
  important: "omit important modifiers",
  syntax:
    "write each utility as its own class, with balanced brackets for arbitrary values",
  functions: "resource and environment functions are not allowed",
  output:
    "animations, global CSS names and arbitrary font families are not allowed",
}

const classRules = [
  "Style the allowed HTML and SVG tags with Tailwind utilities in className. Use grid gap-6 md:grid-cols-2, dark:text-slate-100, and hover:underline. Write classes without a guest prefix.",
  `Use the host theme colors ${Array.from(hostThemeTokens.keys()).join(", ")} for light and dark styling. Examples include bg-paper, text-ink, border-rule, fill-accent, and from-accent/50 to-paper.`,
  "Set a guest CSS variable with [--brand:#0f766e] and read it with text-[var(--brand)]. A variable set by the guest is scoped to the guest namespace. Setting [--accent:#0f766e] overrides text-accent and var(--accent) for that element and its descendants while host controls keep the host accent.",
  `For class names, ${classPolicy.variant} and ${classPolicy.important}. For variant groups and arbitrary values, ${classPolicy.syntax}. In generated CSS, ${classPolicy.functions}, and ${classPolicy.output}.`,
  `Choose up to ${maxGuestFonts} distinct curated fonts per story from ${guestFontIds.map((id) => `font-${id} (${guestFonts[id].label})`).join(", ")}. The font-serif, font-sans, and font-mono utilities use system fonts and do not count toward this limit.`,
  `Use at most ${maxTokenLength} characters per token, ${maxElementTokens} tokens per element and ${maxStoryTokens} distinct tokens per story. Utilities space-x-* and space-y-* are unavailable. For child spacing use a gap utility on a flex or grid parent, for example flex flex-col gap-5 for a vertical stack.`,
  "Classes are checked for the state being rendered. A class used only after a filter change is checked when that state renders. An invalid class rejects the state change and keeps the previous story.",
]

export {
  classPolicy,
  classRules,
  hostThemeTokens,
  maxElementTokens,
  maxStoryTokens,
  maxTokenLength,
}
