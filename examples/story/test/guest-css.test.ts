import { describe, expect, it, vi } from "vitest"
import type { ValidatedTreeNode } from "@ts0/react"
import { createGuestCss, InvalidClass, prefixedClasses } from "../src/guest-css"
import { collectGuestFonts, guestFontIds, guestFonts } from "../src/guest-fonts"
import { createStory } from "../src/story"
import { executeTool } from "../src/story-tools"

function node(
  className: string,
  children: ValidatedTreeNode[] = []
): ValidatedTreeNode {
  return {
    type: "div",
    props: { className },
    commands: {},
    children: children.filter((child) => child !== null),
  }
}

describe("guest utilities", () => {
  it.each([
    ["studio-header", "Unknown utility"],
    ["space-y-4", "Unknown utility"],
    ["divide-y", "Unknown utility"],
    ["sr-only", "Unknown utility"],
    ["animate-spin", "Unknown utility"],
    ["bg-gradient-to-r", "Unknown utility"],
    ["bg-[linear-gradient(red,blue)]", "Forbidden function"],
    ["bg-[url(x)]", "Forbidden function"],
    ["bg-[image-set('x'_1x)]", "Forbidden function"],
    ["[background-image:element(#sample)]", "Forbidden function"],
    ["[background-image:-moz-element(#sample)]", "Forbidden function"],
    ["bg-[src(x)]", "Forbidden function"],
    ["p-[env(safe-area-inset-top)]", "Forbidden function"],
    ["text-[attr(data-x)]", "Forbidden function"],
    ["bg-[var(--host)]", "Forbidden function"],
    ["[&_*]:hidden", "Arbitrary variant"],
    ["hover:[--accent:red]", "Arbitrary custom property"],
    ["hover:(p-4)", "Variant group"],
    ["!p-4", "Important modifier"],
    ["p-4!", "Important modifier"],
    ["p-[calc(2rem+1px]", "Invalid class syntax"],
    ["p-[4px];", "Invalid class syntax"],
    ["p-4\\31", "Invalid class syntax"],
    ["font-[Inter]", "Forbidden CSS output"],
    ["font-[Newsreader]", "Forbidden CSS output"],
    ["font-['Inter']", "Forbidden CSS output"],
    ["font-[...]", "Forbidden CSS output"],
    ["font-[650]", "Forbidden CSS output"],
    ["[font-family:Newsreader]", "Forbidden CSS output"],
    ["[FONT-FAMILY:Newsreader]", "Forbidden CSS output"],
    ["@import", "Invalid class syntax"],
    ["@font-face", "Invalid class syntax"],
    ["[animation:spin]", "Forbidden CSS output"],
    ["[contain:paint;@import]", "Invalid class syntax"],
    ["[color:red;@font-face]", "Invalid class syntax"],
    ["[color:red;@keyframes]", "Invalid class syntax"],
    ["[color:red;@property]", "Invalid class syntax"],
    ["layer-shell:p-4", "Unsupported variant"],
  ])("rejects %s with %s", async (token, reason) => {
    const validate = await createGuestCss()
    await expect(validate(node(token))).rejects.toThrow(reason)
  })

  it("allows literal arbitrary values and prefixes responsive, negative and fixed-position utilities", async () => {
    const validate = await createGuestCss()
    const classes =
      "fixed inset-0 z-50 p-4 w-[37ch] content-['x'] md:-mt-2 md:p-8"
    const css = await validate(node(classes))
    expect(prefixedClasses(classes)).toContain("md:-guest:mt-2 md:guest:p-8")
    expect(css).toContain(".story-preview .guest\\:fixed{position:fixed;}")
    expect(css).toContain(".story-preview .guest\\:inset-0{inset:0;}")
    expect(css).toContain(".story-preview .guest\\:z-50{z-index:50;}")
    expect(css).toContain("width:37ch;")
    expect(css).toContain("content:'x';")
    expect(css.indexOf("padding:1rem;")).toBeLessThan(
      css.indexOf("padding:2rem;")
    )
  })

  it("limits class text, classes on one element, and distinct classes across the story", async () => {
    const validate = await createGuestCss()
    await expect(validate(node("x".repeat(65)))).rejects.toThrow(
      "64 characters"
    )
    await expect(validate(node("block ".repeat(24)))).resolves.toContain(
      "display:block"
    )
    await expect(validate(node("block ".repeat(25)))).rejects.toThrow(
      "24 tokens"
    )
    await expect(validate(node("block ".repeat(10_000)))).rejects.toThrow(
      "24 tokens"
    )
    const distinct = Array.from({ length: 20 }, (_, outer) =>
      node(
        Array.from(
          { length: 20 },
          (_, inner) => `w-[${outer * 20 + inner}px]`
        ).join(" ")
      )
    )
    await expect(validate(node("", distinct))).resolves.toContain("width:399px")
    await expect(validate(node("block", distinct))).rejects.toThrow(
      "400 distinct tokens"
    )
  })

  it("gives all added utilities exactly one scoped declaration", async () => {
    const extra = {
      uppercase: "text-transform:uppercase",
      lowercase: "text-transform:lowercase",
      capitalize: "text-transform:capitalize",
      "normal-case": "text-transform:none",
      "tabular-nums": "font-variant-numeric:tabular-nums",
      "lining-nums": "font-variant-numeric:lining-nums",
      "oldstyle-nums": "font-variant-numeric:oldstyle-nums",
      "proportional-nums": "font-variant-numeric:proportional-nums",
      "normal-nums": "font-variant-numeric:normal",
      "list-disc": "list-style-type:disc",
      "list-decimal": "list-style-type:decimal",
      "list-none": "list-style-type:none",
      "list-inside": "list-style-position:inside",
      "list-outside": "list-style-position:outside",
      "break-inside-avoid": "break-inside:avoid",
      ...Object.fromEntries(
        Array.from({ length: 6 }, (_, index) => [
          `line-clamp-${index + 1}`,
          `line-clamp:${index + 1}`,
        ])
      ),
      ...Object.fromEntries(
        Array.from({ length: 3 }, (_, index) => [
          `columns-${index + 1}`,
          `columns:${index + 1}`,
        ])
      ),
    }
    const validate = await createGuestCss()
    for (const [token, declaration] of Object.entries(extra)) {
      expect(await validate(node(token))).toBe(
        `.story-preview .guest\\:${token}{${declaration};}`
      )
    }
    await expect(validate(node("line-clamp-7 columns-4"))).rejects.toThrow(
      "Unknown utility"
    )
  })

  it("generates one scoped font-family declaration for each curated font", async () => {
    const validate = await createGuestCss()
    expect(guestFontIds).toHaveLength(14)
    for (const id of guestFontIds) {
      expect(await validate(node(`font-${id}`))).toBe(
        `.story-preview .guest\\:font-${id}{font-family:${guestFonts[id].family};}`
      )
    }
  })

  it("counts distinct curated fonts across elements and variants", async () => {
    const validate = await createGuestCss()
    const accepted = node("md:font-display font-serif font-sans font-mono", [
      "Text",
      node("dark:font-editorial hover:font-display"),
      node("font-code md:dark:font-editorial"),
    ])
    const css = await validate(accepted)
    expect(css).toContain("@media (min-width: 768px)")
    expect(css).toContain(
      ".story-preview .md\\:guest\\:font-display{font-family:Fraunces, Georgia, serif;}"
    )
    expect(css).toContain(".story-preview .dark\\:guest\\:font-editorial")
    for (const system of ["serif", "sans", "mono"]) {
      expect(css).toContain(
        `.story-preview .guest\\:font-${system}{font-family:`
      )
    }
    expect(collectGuestFonts(accepted)).toEqual([
      "display",
      "editorial",
      "code",
    ])
    expect(collectGuestFonts(node("font-serif font-sans font-mono"))).toEqual(
      []
    )
    expect(collectGuestFonts(null)).toEqual([])
    const rejected = node("md:font-handwritten", [accepted])
    await expect(validate(rejected)).rejects.toBeInstanceOf(InvalidClass)
    await expect(validate(rejected)).rejects.toThrow(
      "use at most 3 curated fonts in one story"
    )
    await expect(validate(accepted)).resolves.toBe(css)
  })

  it.each(["link", "style"])("rejects a guest <%s> tag", async (tag) => {
    const story = await createStory("export const View = () => <div />")
    const accepted = story.read()
    await expect(
      story.write(`export const View = () => <${tag} />`)
    ).resolves.toMatchObject({
      ok: false,
      error: { message: expect.stringContaining(`Unknown component "${tag}"`) },
    })
    expect(story.read()).toBe(accepted)
  })

  it("reuses equivalent accepted CSS and returns the same rejected verdict", async () => {
    const validate = await createGuestCss()
    const css = await validate(node("p-4 md:p-8"))
    await expect(validate(node("md:p-8 p-4 p-4"))).resolves.toBe(css)
    const first = await validate(node("studio-header")).catch(
      (error: unknown) => error
    )
    const second = await validate(node("studio-header")).catch(
      (error: unknown) => error
    )
    expect(first).toBeInstanceOf(InvalidClass)
    expect(second).toEqual(first)
    await expect(validate(node("p-4 md:p-8"))).resolves.toBe(css)
  })

  it("groups invalid classes with a five-token cap and leaves the accepted snapshot in place", async () => {
    const story = await createStory(
      'export const View = () => <div className="p-4">Original</div>'
    )
    const accepted = story.read()
    const result = await executeTool(story, "edit_story", {
      find: 'className="p-4"',
      replace:
        'className="studio-header bg-[var(--host)] [&_*]:hidden studio-header fake-one fake-two fake-three fake-four"',
    })
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: "INVALID_CLASS",
        message: [
          "Unknown utility:",
          '  "studio-header": use a supported utility',
          '  "fake-one": use a supported utility',
          '  "fake-two": use a supported utility',
          "Forbidden function:",
          '  "bg-[var(--host)]": resource and environment functions are not allowed',
          "Arbitrary variant:",
          '  "[&_*]:hidden": use named responsive or state variants only',
          "… and 2 more rejected.",
        ].join("\n"),
      },
    })
    expect(story.read()).toBe(accepted)
  })

  it("rejects a state change with a newly rendered invalid class and keeps the accepted sheet", async () => {
    const story = await createStory(`
      export const initialState = () => ({})
      export const reducer = (state, action) => ({ ...state, [action.type]: true })
      export const View = (_data, state) => (
        <div className={state.bad ? "studio-header" : state.wide ? "p-8" : "p-4"} />
      )
    `)
    const listener = vi.fn()
    story.subscribe(listener)
    const accepted = story.read()
    await expect(
      story.dispatch(accepted.revision, { type: "bad" })
    ).resolves.toMatchObject({
      ok: false,
      error: {
        code: "INVALID_CLASS",
        message: expect.stringContaining("studio-header"),
      },
    })
    expect(story.read()).toBe(accepted)
    expect(listener).not.toHaveBeenCalled()
    await expect(
      story.dispatch(accepted.revision, { type: "wide" })
    ).resolves.toEqual({ ok: true })
    expect(story.read().css).toContain("padding:2rem;")
    expect(listener).toHaveBeenCalledTimes(1)
  })
})
