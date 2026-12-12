import { actionFor, prop } from "@ts0/react"
import type { PropSchema } from "@ts0/react"
import { createElement } from "react"
import type { ReactNode } from "react"
import { describe, expect, it } from "vitest"
import type { CompiledUiSdkView, UiSdkCatalog } from "../src/index.js"
import { compileUiSdkView, createUiSdkCatalog } from "../src/index.js"
import { rating, ratingView, seats } from "./guest-fixtures.js"

function render({ view }: CompiledUiSdkView) {
  if (view.initialState) {
    throw new Error("Expected a stateless test view.")
  }
  return view.render()
}

const source = rating + ratingView
const button =
  'export const View = () => <Button className="save">Save</Button>'

describe("UI SDK catalogs", () => {
  it("uses the built-in catalog without loading guest modules", () => {
    const defaults = createUiSdkCatalog()
    expect(defaults.behaviors).toEqual([
      "roving-focus",
      "grid-focus",
      "selection",
      "reorder",
    ])
    expect(defaults.components).toMatchObject({
      Button: expect.any(Function),
      Tabs: expect.any(Function),
      Dialog: expect.any(Function),
      Tooltip: expect.any(Function),
    })
    const compiled = compileUiSdkView(button)
    expect(compiled.view.modules).toEqual([])
    expect(compiled.primitives).toEqual({})
    expect(render(compiled)).toMatchObject({
      type: "Button",
      props: { className: "save" },
      children: ["Save"],
    })
  })

  it("accepts a styling override while preserving the original schema and allowlist", () => {
    function ShadcnButton(props: { children?: string }) {
      return createElement("button", { className: "shadcn" }, props.children)
    }
    const options = {
      allow: ["Button"] as const,
      components: { Button: ShadcnButton },
    }
    const { catalog, components } = createUiSdkCatalog(options)
    expect(Object.keys(catalog.imports)).toEqual(["Button"])
    expect(components.Button).toBe(ShadcnButton)
    expect(compileUiSdkView(button, options).components.Button).toBe(
      ShadcnButton
    )
    expect(() =>
      compileUiSdkView(
        button
          .replace("Button className", "Tabs className")
          .replace("</Button>", "</Tabs>"),
        options
      )
    ).toThrow(/Unknown component <Tabs>/)
    expect(() =>
      render(
        compileUiSdkView(
          button.replace('className="save"', 'type="link"'),
          options
        )
      )
    ).toThrow(/invalid value for prop "type": Expected one of /)
  })

  it("reuses a catalog and its host components across views", () => {
    function ShadcnButton(props: { children?: string }) {
      return createElement("button", { className: "shadcn" }, props.children)
    }
    const ui: UiSdkCatalog = createUiSdkCatalog({
      allow: ["Button"],
      components: { Button: ShadcnButton },
      behaviors: ["roving-focus"],
    })
    const first = compileUiSdkView(button, { ui })
    const second = compileUiSdkView(button.replace("Save", "Submit"), { ui })
    for (const compiled of [first, second]) {
      expect(compiled.catalog).toBe(ui.catalog)
      expect(compiled.components).toBe(ui.components)
      expect(compiled.components.Button).toBe(ShadcnButton)
    }
    expect(render(second)).toMatchObject({ children: ["Submit"] })
    const extended = compileUiSdkView(source, { ui })
    expect(extended.components.Button).toBe(ShadcnButton)
    expect(Object.keys(extended.catalog.imports)).toEqual([
      "Button",
      "Rating$Root",
      "Rating$Star",
    ])
    expect(() => compileUiSdkView(seats, { ui })).toThrow(
      /grid-focus is not granted/
    )
    expect(() =>
      compileUiSdkView("export const View = () => <Tabs />", { ui })
    ).toThrow(/Unknown component <Tabs>/)
  })

  it("adds host tags alongside built-in and guest parts from a reusable catalog", () => {
    function HostPanel({ children }: { children?: ReactNode }) {
      return createElement("section", null, children)
    }
    const props: Record<string, PropSchema> = { label: prop.string() }
    const ui = createUiSdkCatalog({
      allow: ["Button"],
      extra: {
        HostPanel: { schema: { props, children: true }, component: HostPanel },
      },
    })
    props.label = prop.number()
    const compiled = compileUiSdkView(
      source
        .replace(
          "return <Rating.Root",
          'return <HostPanel label="Review"><Button>Save</Button><Rating.Root'
        )
        .replace("</Rating.Root>", "</Rating.Root></HostPanel>"),
      { ui }
    )
    expect(compiled.components.HostPanel).toBe(HostPanel)
    expect(render(compiled)).toMatchObject({
      type: "HostPanel",
      props: { label: "Review" },
      children: [{ type: "Button" }, { type: "Rating$Root" }],
    })
  })

  it.each([
    { allow: [] },
    { components: {} },
    { behaviors: [] },
    { extra: {} },
  ])(
    "rejects catalog options combined with a prebuilt catalog %#",
    (options) => {
      const ui = createUiSdkCatalog()
      expect(() => compileUiSdkView(button, { ui, ...options })).toThrow(
        expect.objectContaining({
          code: "INVALID_INPUT",
          message:
            "ui cannot be combined with allow, components, behaviors, extra, extendProps, commands, treeLimits, or module.",
        })
      )
    }
  )

  it("leaves an exported, unused primitive as an ordinary guest declaration", () => {
    const compiled = compileUiSdkView(rating + button)
    expect(compiled.primitives).toEqual({})
    expect(compiled.view.exports).toContain("rating")
    expect(render(compiled)).toMatchObject({ type: "Button" })
  })

  it("keeps the original source location of a basic view syntax error", () => {
    expect(() =>
      compileUiSdkView("export const View = () => <Button", {
        moduleName: "plain.ts0.tsx",
      })
    ).toThrow(
      expect.objectContaining({
        code: "SYNTAX_ERROR",
        span: expect.objectContaining({ module: "plain.ts0.tsx", line: 1 }),
      })
    )
  })
})

describe("generated UI SDK schemas", () => {
  it.each(["Calendar", "DatePicker"])("bounds %s months", (part) => {
    const withMonths = (months: number) =>
      render(
        compileUiSdkView(
          `export const View = () => <${part} months={${months}} />`
        )
      )
    for (const months of [1, 12]) {
      expect(withMonths(months)).toMatchObject({
        type: part,
        props: { months },
      })
    }
    for (const months of [0, 13, 1.5]) {
      expect(() => withMonths(months)).toThrow(
        /invalid value for prop "months"/
      )
    }
  })

  it("admits a dynamic value and validates both sizes of selection payload", () => {
    const tree = render(
      compileUiSdkView(`
      export const View = () => <Combobox
        defaultValue="Project 417" onValueChange={{ type: "choose" }} />
    `)
    )
    if (tree === null || typeof tree === "string" || tree.type === null) {
      throw new Error("Expected a Combobox node.")
    }
    expect(tree.props.defaultValue).toBe("Project 417")
    for (const value of ["Project 417", ["Project 417"], null]) {
      expect(actionFor(tree, "onValueChange", value)).toEqual({
        type: "choose",
        value,
      })
    }
    expect(() => actionFor(tree, "onValueChange", [42])).toThrow(
      /invalid action input/
    )
  })

  it.each([
    [
      '<Calendar mode="another" />',
      /Expected one of "multiple", "range", "single"\./,
    ],
    [
      '<DatePicker mode="range" startName="start" />',
      /unknown prop "startName"/,
    ],
    ['<DatePicker mode="range" endName="end" />', /unknown prop "endName"/],
    ['<ComboboxItem value="outside" />', /must be inside/],
    [
      '<Pagination><PaginationLink page={2} href="javascript:bad" /></Pagination>',
      /Unsafe URL/,
    ],
    [
      '<Tree><TreeItems items={[{value: "id", label: "Label", children: [{value: 2, label: "Leaf"}]}]} /></Tree>',
      /schema rejected/,
    ],
    ['<FileInput value={["not a File"]} />', /unknown prop "value"/],
    [
      '<FileInput><FileInputDropzone pasteTarget="document" /></FileInput>',
      /unknown prop "pasteTarget"/,
    ],
    ['<Resizable autoSaveId="host" />', /unknown prop "autoSaveId"/],
    ['<ToastRegion toaster="host" />', /unknown prop "toaster"/],
  ])("rejects invalid generated catalog input %#", (jsx, message) => {
    expect(() =>
      render(compileUiSdkView(`export const View = () => ${jsx}`))
    ).toThrow(message)
  })
})

describe("single-file guest views", () => {
  it("registers two primitives independently and preserves their JSX callers", () => {
    const more = `
      export const badge = () => definePrimitive({
        name: "status-badge",
        state: () => ({}),
        api: () => ({}),
        slots: slot => ({ root: slot({ attrs: () => ({ role: "status" }) }) }),
      })
    `
    const view = ratingView
      .replace(
        "  return <Rating.Root",
        `
        const Badge = createParts(
          badge,
          { root: "span" }
        )
        return <><Badge.Root>Ready</Badge.Root><Rating.Root`
      )
      .replace("</Rating.Root>", "</Rating.Root></>")
    const compiled = compileUiSdkView(rating + more + view)
    expect(Object.keys(compiled.primitives)).toEqual(["Rating", "Badge"])
    expect(Object.keys(compiled.components)).toEqual(
      expect.arrayContaining(["Rating$Root", "Rating$Star", "Badge$Root"])
    )
    const tree = render(compiled)
    expect(tree).toMatchObject({
      type: null,
      children: [
        { type: "Badge$Root", children: ["Ready"] },
        {
          type: "Rating$Root",
          children: expect.arrayContaining([
            expect.objectContaining({
              type: "Rating$Star",
              props: { key: "1", value: "1" },
              children: ["1"],
            }),
          ]),
        },
      ],
    })
    if (
      !tree ||
      typeof tree === "string" ||
      typeof tree.children[0] !== "object"
    ) {
      throw new Error("Missing registered JSX output.")
    }
    expect(
      compiled.view.sourceOf(tree.children[0])?.callSites?.[0]
    ).toMatchObject({
      line:
        (rating + more + view)
          .split("\n")
          .findIndex((line) => line.includes("<Badge.Root>")) + 1,
      column:
        (rating + more + view)
          .split("\n")
          .find((line) => line.includes("<Badge.Root>"))!
          .indexOf("<Badge.Root>") + 1,
    })
  })

  it("ignores registrations that appear only in comments, strings and JSX text", () => {
    const decoy = 'const Trap = createParts(rating, { root: "script" })'
    const view = ratingView
      .replace(
        "  const Rating",
        `  // ${decoy}\n  const sample = ${JSON.stringify(decoy)}\n  const Rating`
      )
      .replace(
        "return <Rating.Root",
        `return < >${decoy.replaceAll("{", "&#123;").replaceAll("}", "&#125;")}<Rating.Root`
      )
      .replace("</Rating.Root>", "</Rating.Root></ >")
    const compiled = compileUiSdkView(rating + view)
    expect(Object.keys(compiled.primitives)).toEqual(["Rating"])
    expect(render(compiled)).toMatchObject({
      type: null,
      children: expect.arrayContaining([decoy]),
    })
  })

  it("preserves lexical binding of an aliased createParts import", () => {
    const aliased = source
      .replace("createParts,", "createParts as p,")
      .replace(
        'createParts(rating, { root: "div", star: "button" })',
        'p(\n    rating, { root: "div", star: "button" }\n  )'
      )
    expect(render(compileUiSdkView(aliased))).toMatchObject({
      type: "Rating$Root",
    })
  })

  it("rejects a shadowed createParts binding", () => {
    const shadowed = source.replace(
      "function View()",
      "function View(createParts)"
    )
    expect(() => compileUiSdkView(shadowed)).toThrow(
      /Expected const Name = createParts/
    )
  })

  it("does not substitute an exported factory for a local shadow", () => {
    const shadowed = source
      .replace("export const rating", "export const candidate")
      .replace("function View()", "function View(candidate = () => null)")
      .replace("createParts(rating,", "createParts(candidate,")
    expect(() => render(compileUiSdkView(shadowed))).toThrow(
      /Method "Root" is not allowed on object/
    )
  })

  it("rejects a duplicate registration namespace", () => {
    const duplicate =
      source +
      `
      export function Other() {
        const Rating = createParts(rating, { root: "div", star: "button" })
        return <Rating.Root />
      }
    `
    expect(() => compileUiSdkView(duplicate)).toThrow(
      /Duplicate guest parts namespace "Rating"/
    )
  })

  it("validates ancestry and slot props through the catalog", () => {
    const misplaced =
      rating +
      `
      export function View() {
        const Rating = createParts(rating, { root: "div", star: "button" })
        return <Rating.Star value="1" />
      }
    `
    expect(() => render(compileUiSdkView(misplaced))).toThrow(
      expect.objectContaining({ code: "MISPLACED_COMPONENT" })
    )
    expect(() =>
      render(compileUiSdkView(source.replace("value={value}", "value={1}")))
    ).toThrow(/Expected a string/)
    expect(() =>
      render(
        compileUiSdkView(
          source.replace("value={value}", 'href="/unexpected" value={value}')
        )
      )
    ).toThrow(/unknown prop "href"/)
  })

  it("validates a controlled root action's descriptor and data shape", () => {
    const action = source
      .replace(
        "export function View()",
        `export const initialState = () => 1
export const reducer = (state, action) => action.value
export function View()`
      )
      .replace("defaultValue={1}", 'value={1} onValueChange={{ type: "rate" }}')
    const { view } = compileUiSdkView(action)
    const tree = view.render(undefined, 1)
    expect(tree).toMatchObject({ actions: { onValueChange: { type: "rate" } } })
  })

  it("rejects forbidden tags and ungranted behaviors", () => {
    expect(() =>
      compileUiSdkView(source.replace('star: "button"', 'star: "script"'), {
        moduleName: "rating.ts0.tsx",
      })
    ).toThrow(
      expect.objectContaining({
        code: "INVALID_INPUT",
        message: "Unsupported guest element tag.",
        span: expect.objectContaining({ module: "rating.ts0.tsx" }),
      })
    )
    expect(() => compileUiSdkView(seats, { behaviors: ["selection"] })).toThrow(
      /grid-focus is not granted/
    )
  })

  it.each(["br", "col", "hr", "wbr"])(
    "refuses children on a guest %s part",
    (tag) => {
      const compiled = compileUiSdkView(
        source.replace('star: "button"', `star: "${tag}"`)
      )
      expect(() => render(compiled)).toThrow("does not accept children")
    }
  )

  it.each([
    "form",
    "input",
    "iframe",
    "script",
    "style",
    "svg",
    "img",
    "custom-el",
  ])("rejects %s in createParts", (tag) => {
    expect(() =>
      compileUiSdkView(source.replace('star: "button"', `star: "${tag}"`))
    ).toThrow(
      expect.objectContaining({
        code: "INVALID_INPUT",
        message: "Unsupported guest element tag.",
      })
    )
  })

  it("checks source and descriptor fuel limits", () => {
    expect(() =>
      compileUiSdkView(source, { limits: { maxSourceLength: 100 } })
    ).toThrow(expect.objectContaining({ code: "SOURCE_LIMIT" }))
    expect(() => compileUiSdkView(source, { limits: { maxFuel: 30 } })).toThrow(
      expect.objectContaining({ code: "FUEL_EXCEEDED" })
    )
  })

  it("preserves the original guest factory bind error and module name", () => {
    const invalid =
      "export const rating = () => missing()\n" +
      'import { createParts } from "@ts0/ui-sdk/guest"\n' +
      ratingView
    expect(() =>
      compileUiSdkView(invalid, { moduleName: "rating.ts0.tsx" })
    ).toThrow(
      expect.objectContaining({
        code: "UNKNOWN_IDENTIFIER",
        span: { module: "rating.ts0.tsx", line: 1, column: 29 },
      })
    )
  })

  it.each([
    [
      '"aria-label": "Rating"',
      'onclick: "forbidden"',
      /Invalid guest attribute onclick/,
    ],
    [
      '"--star-size": "20px"',
      'width: "20px"',
      /Invalid guest CSS custom property/,
    ],
    [
      '"--star-size": "20px"',
      '"--star-size": "url(https://example.com)"',
      /Invalid guest CSS custom property/,
    ],
  ])(
    "rejects unsafe guest attrs and CSS before renderer handoff %#",
    (original, unsafe, message) => {
      const compiled = compileUiSdkView(source.replace(original, unsafe))
      const instance = compiled.primitives.Rating!.primitive({ id: "rating" })
      try {
        expect(() =>
          instance.api.attrs("root", instance.get(), { key: "", props: {} })
        ).toThrow(message)
      } finally {
        instance.destroy()
      }
    }
  )

  it.each(["present", "attrs", "event"])(
    "rejects guest agent action colliding with reserved internal API member %s",
    (name) => {
      const colliding = source
        .replace("rate: value =>", `${name}: value =>`)
        .replace('actions: ["rate"]', `actions: ["${name}"]`)
      expect(() => compileUiSdkView(colliding)).toThrow(
        new RegExp(`reserved api member ${name}`)
      )
    }
  )
})
