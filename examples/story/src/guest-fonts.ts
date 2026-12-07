import type { ValidatedTreeNode } from "@ts0/react"
import { classTokens, splitToken } from "./guest-class-tokens.ts"

function font<const Id extends string>(
  id: Id,
  label: string,
  family: string,
  href: string
) {
  return Object.freeze({ id, label, family, href })
}

const guestFonts = Object.freeze({
  editorial: font(
    "editorial",
    "Newsreader",
    'Newsreader, Georgia, "Times New Roman", serif',
    "https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,400..700;1,6..72,400..700&display=swap"
  ),
  display: font(
    "display",
    "Fraunces",
    "Fraunces, Georgia, serif",
    "https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,400..800;1,9..144,400..800&display=swap"
  ),
  classic: font(
    "classic",
    "Playfair Display",
    '"Playfair Display", Georgia, serif',
    "https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,400..900;1,400..900&display=swap"
  ),
  ui: font(
    "ui",
    "Inter",
    "Inter, system-ui, sans-serif",
    "https://fonts.googleapis.com/css2?family=Inter:wght@400..700&display=swap"
  ),
  grotesk: font(
    "grotesk",
    "Space Grotesk",
    '"Space Grotesk", system-ui, sans-serif',
    "https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400..700&display=swap"
  ),
  humanist: font(
    "humanist",
    "Plus Jakarta Sans",
    '"Plus Jakarta Sans", system-ui, sans-serif',
    "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:ital,wght@0,400..800;1,400..800&display=swap"
  ),
  condensed: font(
    "condensed",
    "Oswald",
    "Oswald, system-ui, sans-serif",
    "https://fonts.googleapis.com/css2?family=Oswald:wght@400..700&display=swap"
  ),
  slab: font(
    "slab",
    "Roboto Slab",
    '"Roboto Slab", Georgia, serif',
    "https://fonts.googleapis.com/css2?family=Roboto+Slab:wght@400..700&display=swap"
  ),
  code: font(
    "code",
    "JetBrains Mono",
    '"JetBrains Mono", ui-monospace, SFMono-Regular, Consolas, monospace',
    "https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400..700&display=swap"
  ),
  handwritten: font(
    "handwritten",
    "Caveat",
    "Caveat, cursive",
    "https://fonts.googleapis.com/css2?family=Caveat:wght@400..700&display=swap"
  ),
  cursive: font(
    "cursive",
    "Dancing Script",
    '"Dancing Script", cursive',
    "https://fonts.googleapis.com/css2?family=Dancing+Script:wght@400..700&display=swap"
  ),
  pixel: font(
    "pixel",
    "Pixelify Sans",
    '"Pixelify Sans", ui-monospace, monospace',
    "https://fonts.googleapis.com/css2?family=Pixelify+Sans:wght@400..700&display=swap"
  ),
  childlike: font(
    "childlike",
    "Playpen Sans",
    '"Playpen Sans", cursive',
    "https://fonts.googleapis.com/css2?family=Playpen+Sans:wght@400..800&display=swap"
  ),
  informal: font(
    "informal",
    "Shantell Sans",
    '"Shantell Sans", cursive',
    "https://fonts.googleapis.com/css2?family=Shantell+Sans:ital,wght@0,400..800;1,400..800&display=swap"
  ),
})

type GuestFontId = keyof typeof guestFonts

const guestFontIds = Object.freeze(Object.keys(guestFonts) as GuestFontId[])
const maxGuestFonts = 3

function guestFontId(utility: string): GuestFontId | undefined {
  if (utility.startsWith("font-")) {
    const id = utility.slice(5)
    if (Object.hasOwn(guestFonts, id)) {
      return id as GuestFontId
    }
  }
}

function collectGuestFonts(tree: ValidatedTreeNode): readonly GuestFontId[] {
  const fonts = new Set<GuestFontId>()
  function walk(node: ValidatedTreeNode) {
    if (node === null || typeof node === "string") {
      return
    }
    if (typeof node.props.className === "string") {
      for (const token of classTokens(node.props.className)) {
        const id = guestFontId(splitToken(token).utility)
        if (id !== undefined) {
          fonts.add(id)
        }
      }
    }
    node.children.forEach(walk)
  }
  walk(tree)
  return [...fonts]
}

function loadGuestFonts(fonts: readonly GuestFontId[]): void {
  if (typeof document === "undefined") {
    return
  }
  for (const id of fonts) {
    if (!Object.hasOwn(guestFonts, id)) {
      continue
    }
    const spec = guestFonts[id]
    if (document.head.querySelector(`link[data-story-font="${spec.id}"]`)) {
      continue
    }
    const link = document.createElement("link")
    link.rel = "stylesheet"
    link.href = spec.href
    link.dataset.storyFont = spec.id
    document.head.append(link)
  }
}

export {
  collectGuestFonts,
  guestFontId,
  guestFontIds,
  guestFonts,
  loadGuestFonts,
  maxGuestFonts,
}
export type { GuestFontId }
