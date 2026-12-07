import { afterEach, describe, expect, it, vi } from "vitest"
import { guestFontIds, guestFonts, loadGuestFonts } from "../src/guest-fonts"
import type { GuestFontId } from "../src/guest-fonts"

afterEach(() => vi.unstubAllGlobals())

describe("curated guest font loading", () => {
  it("uses a frozen palette of fixed variable Google Fonts URLs and self-hosted Geist Pixel", () => {
    expect(Object.isFrozen(guestFonts)).toBe(true)
    expect(Object.isFrozen(guestFontIds)).toBe(true)
    const axes: Record<GuestFontId, string | undefined> = {
      editorial: "Newsreader:ital,opsz,wght@0,6..72,400..700;1,6..72,400..700",
      display: "Fraunces:ital,opsz,wght@0,9..144,400..800;1,9..144,400..800",
      classic: "Playfair Display:ital,wght@0,400..900;1,400..900",
      ui: "Inter:wght@400..700",
      grotesk: "Space Grotesk:wght@400..700",
      humanist: "Plus Jakarta Sans:ital,wght@0,400..800;1,400..800",
      condensed: "Oswald:wght@400..700",
      slab: "Roboto Slab:wght@400..700",
      code: "JetBrains Mono:wght@400..700",
      handwritten: "Caveat:wght@400..700",
      cursive: "Dancing Script:wght@400..700",
      pixel: undefined,
      childlike: "Playpen Sans:wght@400..800",
      informal: "Shantell Sans:ital,wght@0,400..800;1,400..800",
    }
    expect(guestFontIds).toEqual(Object.keys(axes))
    for (const id of guestFontIds) {
      const spec = guestFonts[id]
      expect(Object.isFrozen(spec)).toBe(true)
      expect(spec.id).toBe(id)
      const axis = axes[id]
      if (axis === undefined) {
        expect(spec.label).toBe("Geist Pixel Square")
        expect(spec.href).toBeUndefined()
      } else {
        const url = new URL(spec.href!)
        expect(spec.label).toBe(axis.split(":")[0])
        expect(url.origin + url.pathname).toBe(
          "https://fonts.googleapis.com/css2"
        )
        expect([...url.searchParams]).toEqual([
          ["family", axis],
          ["display", "swap"],
        ])
      }
    }
  })

  it("adds each requested stylesheet once and reuses an existing link", () => {
    const existing = {
      rel: "stylesheet",
      href: guestFonts.editorial.href,
      dataset: { storyFont: "editorial" },
    }
    const links = [existing]
    const createElement = vi.fn(() => ({ dataset: {} }))
    vi.stubGlobal("document", {
      head: {
        querySelector: (selector: string) =>
          links.find(
            (link) =>
              selector === `link[data-story-font="${link.dataset.storyFont}"]`
          ),
        append: (link: typeof existing) => links.push(link),
      },
      createElement,
    })
    loadGuestFonts([])
    expect(createElement).not.toHaveBeenCalled()
    loadGuestFonts(["editorial", "display", "display"])
    loadGuestFonts(["display", "editorial", "constructor" as GuestFontId])
    expect(createElement).toHaveBeenCalledExactlyOnceWith("link")
    expect(links).toEqual([
      existing,
      {
        rel: "stylesheet",
        href: guestFonts.display.href,
        dataset: { storyFont: "display" },
      },
    ])
  })

  it("does nothing without a document", () => {
    vi.stubGlobal("document", undefined)
    expect(() => loadGuestFonts(guestFontIds)).not.toThrow()
  })
})
