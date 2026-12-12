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
    ["animate-spin", "Unknown utility"],
    ["blur-4xl", "Unknown utility"],
    ["backdrop-blur-4xl", "Unknown utility"],
    ["mix-blend-invalid", "Unknown utility"],
    ["bg-gradient-to-x", "Unknown utility"],
    ["from-unknown", "Unknown utility"],
    ["from-[foobar]", "Unknown utility"],
    ["from-[url(x)]", "Forbidden function"],
    ["bg-[linear-gradient(red,url(x))]", "Forbidden function"],
    ["bg-[linear-gradient(red,element(#sample))]", "Forbidden function"],
    ["bg-[url(x)]", "Forbidden function"],
    ["bg-[image-set('x'_1x)]", "Forbidden function"],
    ["[background-image:element(#sample)]", "Forbidden function"],
    ["[background-image:-moz-element(#sample)]", "Forbidden function"],
    ["bg-[src(x)]", "Forbidden function"],
    ["p-[env(safe-area-inset-top)]", "Forbidden function"],
    ["text-[attr(data-x)]", "Forbidden function"],
    ["[--x:url(x)]", "Forbidden function"],
    ["[--x:element(#host)]", "Forbidden function"],
    ["[--x:var(--y,_paint(x))]", "Forbidden function"],
    ["bg-[var(--x,url(x))]", "Forbidden function"],
    [
      "bg-[var(--accent,var(--x,env(safe-area-inset-top)))]",
      "Forbidden function",
    ],
    ["[&_*]:hidden", "Arbitrary variant"],
    ["[--:red]", "Invalid custom property"],
    ["[--bad.name:red]", "Invalid custom property"],
    ["bg-[var(--)]", "Invalid custom property"],
    ["bg-[var(--bad.name)]", "Invalid custom property"],
    ["bg-[--guest-shadow]", "Invalid custom property"],
    ["[color:--guest-shadow]", "Invalid custom property"],
    ["hover:(p-4)", "Variant group"],
    ["!p-4", "Important modifier"],
    ["p-4!", "Important modifier"],
    ["p-[calc(2rem+1px]", "Invalid class syntax"],
    ["p-[4px];", "Invalid class syntax"],
    ["p-4\\31", "Invalid class syntax"],
    ["font-[Inter]", "Forbidden CSS output"],
    ["font-[Newsreader]", "Forbidden CSS output"],
    ["font-['Inter']", "Forbidden CSS output"],
    ["font-[var(--x)]", "Forbidden CSS output"],
    ["font-[...]", "Forbidden CSS output"],
    ["font-[650]", "Forbidden CSS output"],
    ["[font-family:Newsreader]", "Forbidden CSS output"],
    ["[FONT-FAMILY:Newsreader]", "Forbidden CSS output"],
    ["@import", "Invalid class syntax"],
    ["@font-face", "Invalid class syntax"],
    ["[animation:spin]", "Forbidden CSS output"],
    ["[animation:var(--x)]", "Forbidden CSS output"],
    ["[-webkit-animation:var(--x)]", "Forbidden CSS output"],
    ["[timeline-scope:var(--x)]", "Forbidden CSS output"],
    ["[view-transition-name:var(--x)]", "Forbidden CSS output"],
    ["[anchor-name:var(--x)]", "Forbidden CSS output"],
    ["[container-name:var(--x)]", "Forbidden CSS output"],
    ["[contain:paint;@import]", "Invalid class syntax"],
    ["[color:red;@font-face]", "Invalid class syntax"],
    ["[color:red;@keyframes]", "Invalid class syntax"],
    ["[color:red;@property]", "Invalid class syntax"],
    ["layer-shell:p-4", "Unsupported variant"],
  ])("rejects %s with %s", async (token, reason) => {
    const validate = await createGuestCss()
    await expect(validate(node(token))).rejects.toThrow(reason)
  })

  it("names the arbitrary-property form for an unknown utility", async () => {
    const validate = await createGuestCss()
    await expect(validate(node("divide-y"))).rejects.toThrow(
      '"divide-y": use a supported utility or an arbitrary property in the form [property:value]'
    )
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

  it("supports arbitrary CSS gradients and bg-gradient-to-* utilities with scoped stops", async () => {
    const validate = await createGuestCss()
    const arbitrary = await validate(
      node(
        "bg-[linear-gradient(to_right,#f59e0b,#ef4444)] md:bg-[radial-gradient(circle,#fff,#000)] dark:bg-[conic-gradient(#f59e0b,#ef4444)]"
      )
    )
    expect(arbitrary).toContain(
      "background-image:linear-gradient(to right,#f59e0b,#ef4444);"
    )
    expect(arbitrary).toContain(
      "background-image:radial-gradient(circle,#fff,#000);"
    )
    expect(arbitrary).toContain(
      "background-image:conic-gradient(#f59e0b,#ef4444);"
    )

    const directions = {
      t: "to top",
      tr: "to top right",
      r: "to right",
      br: "to bottom right",
      b: "to bottom",
      bl: "to bottom left",
      l: "to left",
      tl: "to top left",
    }
    for (const [key, side] of Object.entries(directions)) {
      const css = await validate(node(`bg-gradient-to-${key}`))
      expect(css).toBe(
        `.story-preview .guest\\:bg-gradient-to-${key}{background-image:linear-gradient(${side}, var(--guest-gradient-stops, transparent, var(--guest-gradient-to, transparent)));}`
      )
    }

    const composed = await validate(
      node(
        "to-rose-500/80 via-[#f97316] from-amber-500 bg-gradient-to-r dark:from-transparent dark:to-current"
      )
    )
    expect(composed).toContain(
      "--guest-gradient-from:rgb(245 158 11);--guest-gradient-to:rgb(245 158 11 / 0);--guest-gradient-stops:var(--guest-gradient-from), var(--guest-gradient-to);"
    )
    expect(composed).toContain(
      "--guest-gradient-to:rgb(249 115 22 / 0);--guest-gradient-stops:var(--guest-gradient-from, transparent), rgb(249 115 22), var(--guest-gradient-to);"
    )
    expect(composed).toContain("--guest-gradient-to:rgb(244 63 94 / 0.8);")
    expect(composed).toContain("--guest-gradient-from:transparent;")
    expect(composed).toContain("--guest-gradient-to:currentColor;")
    expect(composed.indexOf("from-amber-500")).toBeLessThan(
      composed.indexOf("via-\\[\\#f97316\\]")
    )
    expect(composed.indexOf("via-\\[\\#f97316\\]")).toBeLessThan(
      composed.indexOf("to-rose-500")
    )
  })

  it("uses the preview palette for theme utilities, gradient stops and opacity", async () => {
    const validate = await createGuestCss()
    const utilities = {
      "bg-paper": "background-color:var(--guest-var-paper, var(--paper));",
      "bg-desk": "background-color:var(--guest-var-desk, var(--desk));",
      "text-ink": "color:var(--guest-var-ink, var(--ink));",
      "text-muted": "color:var(--guest-var-muted, var(--muted));",
      "border-rule": "border-color:var(--guest-var-rule, var(--rule));",
      "text-accent": "color:var(--guest-var-accent, var(--accent));",
      "bg-accent-wash":
        "background-color:var(--guest-var-accent-wash, var(--accent-wash));",
      "fill-accent": "fill:var(--guest-var-accent, var(--accent));",
      "stroke-rule": "stroke:var(--guest-var-rule, var(--rule));",
      "from-accent":
        "--guest-gradient-from:var(--guest-var-accent, var(--accent));",
      "via-accent-wash": ", var(--guest-var-accent-wash, var(--accent-wash)), ",
      "to-paper": "--guest-gradient-to:var(--guest-var-paper, var(--paper));",
      "hover:bg-accent/15":
        "background-color:color-mix(in srgb, var(--guest-var-accent, var(--accent)) 15%, transparent);",
      "from-accent/50":
        "--guest-gradient-from:color-mix(in srgb, var(--guest-var-accent, var(--accent)) 50%, transparent);",
    }
    for (const [token, declaration] of Object.entries(utilities)) {
      expect(await validate(node(token))).toContain(declaration)
    }
  })

  it("namespaces guest writes and resolves nested variable reads without changing selectors", async () => {
    const validate = await createGuestCss()
    const css = await validate(
      node(
        "[--brand:#0f766e] dark:[--brand:#5eead4] [--b:var(--a)] [--Brand_2:red] text-[var(--Brand_2)] text-[var(--brand)] bg-[linear-gradient(to_right,var(--brand),var(--accent))] from-[var(--brand)] text-[var(--a,var(--b,#000))]"
      )
    )
    expect(css).toContain(
      ".story-preview .guest\\:\\[--brand\\:\\#0f766e\\]{--guest-var-brand:#0f766e;}"
    )
    expect(css).toContain("@media (prefers-color-scheme: dark)")
    expect(css).toContain("--guest-var-brand:#5eead4;")
    expect(css).toContain("--guest-var-b:var(--guest-var-a);")
    expect(css).toContain("--guest-var-Brand_2:red;")
    expect(css).toContain("color:var(--guest-var-Brand_2);")
    expect(css).toContain("color:var(--guest-var-brand);")
    expect(css).toContain(
      "background-image:linear-gradient(to right,var(--guest-var-brand),var(--guest-var-accent, var(--accent)));"
    )
    expect(css).toContain("--guest-gradient-from:var(--guest-var-brand);")
    expect(css).toContain("color:var(--guest-var-a,var(--guest-var-b,#000));")
  })

  it("allows local palette overrides while keeping host and preset variables isolated", async () => {
    const story = await createStory(`
      export const View = () => (
        <div className="[--paper:red] [--ui-background:red] [--guest-shadow:none] hover:[--accent:red]">
          <div className="text-accent bg-[var(--host)] bg-[var(--ui-background)] bg-[var(--guest-shadow)] bg-[var(--shell-brand)] bg-[var(--accent)] text-[var(--accent,_#000)] [color:var(--paper,var(--ink,#fff))]" />
        </div>
      )
    `)
    const { css } = story.read()
    for (const name of ["paper", "ui-background", "guest-shadow", "accent"]) {
      expect(css).toContain("{--guest-var-" + name + ":")
      expect(css).not.toContain("{--" + name + ":")
    }
    for (const name of [
      "host",
      "ui-background",
      "guest-shadow",
      "shell-brand",
    ]) {
      expect(css).toContain("background-color:var(--guest-var-" + name + ");")
      expect(css).not.toContain("var(--" + name + ")")
    }
    expect(css).toContain(
      "background-color:var(--guest-var-accent, var(--accent));"
    )
    expect(css).toContain("color:var(--guest-var-accent, var(--accent));")
    expect(css).toContain("color:var(--guest-var-accent, var(--accent, #000));")
    expect(css).toContain(
      "color:var(--guest-var-paper, var(--paper,var(--guest-var-ink, var(--ink,#fff))));"
    )
  })

  it("supports editorial variants and added visual and accessibility utilities", async () => {
    const validate = await createGuestCss()
    const css = await validate(
      node(
        "bg-clip-text sr-only not-sr-only blur-none blur blur-md backdrop-blur-none backdrop-blur backdrop-blur-lg mix-blend-multiply open:bg-stone-100 print:hidden max-md:hidden selection:bg-amber-200 first-letter:text-5xl first-line:font-semibold marker:text-amber-700"
      )
    )
    expect(css).toContain("-webkit-background-clip:text;background-clip:text;")
    expect(css).toContain(
      ".story-preview .guest\\:sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0, 0, 0, 0);white-space:nowrap;border-width:0;}"
    )
    expect(css).toContain(
      ".story-preview .guest\\:not-sr-only{position:static;width:auto;height:auto;padding:0;margin:0;overflow:visible;clip:auto;white-space:normal;}"
    )
    expect(css).toContain(".story-preview .guest\\:blur-none{filter:none;}")
    expect(css).toContain(".story-preview .guest\\:blur{filter:blur(8px);}")
    expect(css).toContain(".story-preview .guest\\:blur-md{filter:blur(12px);}")
    expect(css).toContain(
      ".story-preview .guest\\:backdrop-blur-none{-webkit-backdrop-filter:none;backdrop-filter:none;}"
    )
    expect(css).toContain(
      ".story-preview .guest\\:backdrop-blur{-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);}"
    )
    expect(css).toContain(
      ".story-preview .guest\\:backdrop-blur-lg{-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px);}"
    )
    expect(css).toContain(
      ".story-preview .guest\\:mix-blend-multiply{mix-blend-mode:multiply;}"
    )
    expect(css).toContain(":is([open],:popover-open,:open)")
    expect(css).toContain("@media print{")
    expect(css).toContain("@media (max-width: 767.9px){")
    expect(css).toContain("::selection")
    expect(css).toContain("::first-letter")
    expect(css).toContain("::first-line")
    expect(css).toContain("::marker")
  })

  it("limits class text, classes on one element, and distinct classes across the story", async () => {
    const validate = await createGuestCss()
    await expect(validate(node("x".repeat(129)))).rejects.toThrow(
      "128 characters"
    )
    await expect(validate(node("block ".repeat(48)))).resolves.toContain(
      "display:block"
    )
    await expect(validate(node("block ".repeat(49)))).rejects.toThrow(
      "48 tokens"
    )
    await expect(validate(node("block ".repeat(10_000)))).rejects.toThrow(
      "48 tokens"
    )
    const distinct = Array.from({ length: 16 }, (_, outer) =>
      node(
        Array.from(
          { length: 32 },
          (_, inner) => `w-[${outer * 32 + inner}px]`
        ).join(" ")
      )
    )
    await expect(validate(node("", distinct))).resolves.toContain("width:511px")
    await expect(validate(node("block", distinct))).rejects.toThrow(
      "512 distinct tokens"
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
      table: "display:table",
      "inline-table": "display:inline-table",
      "table-caption": "display:table-caption",
      "table-cell": "display:table-cell",
      "table-column": "display:table-column",
      "table-column-group": "display:table-column-group",
      "table-footer-group": "display:table-footer-group",
      "table-header-group": "display:table-header-group",
      "table-row-group": "display:table-row-group",
      "table-row": "display:table-row",
      "table-auto": "table-layout:auto",
      "table-fixed": "table-layout:fixed",
      "border-collapse": "border-collapse:collapse",
      "border-separate": "border-collapse:separate",
      "caption-top": "caption-side:top",
      "caption-bottom": "caption-side:bottom",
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
    await expect(
      validate(node("line-clamp-7 columns-4 table-header"))
    ).rejects.toThrow("Unknown utility")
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
      edits: [
        {
          old_string: 'className="p-4"',
          new_string:
            'className="studio-header p-[env(safe-area-inset-top)] [&_*]:hidden studio-header fake-one fake-two fake-three fake-four"',
        },
      ],
    })
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: "INVALID_CLASS",
        message: [
          "Unknown utility:",
          '  "studio-header": use a supported utility or an arbitrary property in the form [property:value]',
          '  "fake-one": use a supported utility or an arbitrary property in the form [property:value]',
          '  "fake-two": use a supported utility or an arbitrary property in the form [property:value]',
          "Forbidden function:",
          '  "p-[env(safe-area-inset-top)]": resource and environment functions are not allowed',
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
