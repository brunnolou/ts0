import { prop, renderTree } from "@ts0/react"
import type { PropSchema } from "@ts0/react"
import { createElement, isValidElement } from "react"
import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import type { CompiledUiSdkView, UiSdkCatalogOptions } from "../src/index.js"
import { compileUiSdkView, createUiSdkCatalog } from "../src/index.js"
import { rating, ratingView } from "./guest-fixtures.js"

type HostButtonProps = {
  readonly variant?: string
  readonly onPress?: () => boolean
  readonly children?: ReactNode
}

function HostButton({ variant, onPress, children }: HostButtonProps) {
  return createElement(
    "button",
    { "data-variant": variant, onClick: onPress },
    children
  )
}

const options = {
  allow: ["Button"],
  components: { Button: HostButton },
  commands: { submit: { payload: { id: prop.string() } } },
  extendProps: {
    Button: {
      variant: prop.optional(prop.enum(["primary", "ghost"])),
      onPress: prop.optional(prop.command(["submit"])),
    },
  },
  treeLimits: { maxNodes: 64, maxTextLength: 8192 },
  module: "@ds",
} satisfies UiSdkCatalogOptions

const submit = `import { Button } from "@ds"
export const View = () =>
  <Button variant="ghost" onPress={{ type: "submit", payload: { id: "a" } }}>
    Save
  </Button>
`

const buttons = (count: number) =>
  `export const View = () => <>${"<Button />".repeat(count)}</>`

const guest = (extra: string) =>
  (rating + ratingView)
    .replace("return <Rating.Root", `return <>${extra}<Rating.Root`)
    .replace("</Rating.Root>", "</Rating.Root></>")
const guestSubmit = guest(
  '<Button variant="ghost" onPress={{ type: "submit", payload: { id: "a" } }}>Save</Button>'
)

function render({ view }: CompiledUiSdkView) {
  if (view.initialState) {
    throw new Error("Expected a stateless test view.")
  }
  return view.render()
}

function dispatchPress(compiled: CompiledUiSdkView) {
  const onCommand = vi.fn()
  const element = renderTree(render(compiled), compiled.components, {
    onCommand,
  })
  if (!isValidElement<HostButtonProps>(element)) {
    throw new Error("Expected a Button element.")
  }
  expect(renderToStaticMarkup(element)).toBe(
    '<button data-variant="ghost">Save</button>'
  )
  expect(element.props.onPress?.()).toBe(true)
  return onCommand
}

describe("catalog commands, tree limits and module", () => {
  it("renders extended props and a catalog command under tree limits", () => {
    const ui = createUiSdkCatalog(options)
    expect(ui.catalog.module).toBe("@ds")
    const compiled = compileUiSdkView(submit, { ui })
    expect(compiled.catalog).toBe(ui.catalog)
    expect(dispatchPress(compiled)).toHaveBeenCalledWith(
      { type: "submit", payload: { id: "a" } },
      expect.objectContaining({ prop: "onPress" })
    )
    expect(() =>
      render(compileUiSdkView(submit.replace('"ghost"', '"danger"'), { ui }))
    ).toThrow(/invalid value for prop "variant"/)
    expect(() =>
      render(compileUiSdkView(submit.replace('"submit"', '"delete"'), { ui }))
    ).toThrow(/unknown or disallowed command "delete"/)
    expect(() => render(compileUiSdkView(buttons(63), { ui }))).not.toThrow()
    expect(() => render(compileUiSdkView(buttons(64), { ui }))).toThrow(
      expect.objectContaining({ code: "NODE_LIMIT" })
    )
  })

  it("keeps commands, tree limits and module in a catalog with guest parts", () => {
    const compiled = compileUiSdkView(guestSubmit, options)
    expect(Object.keys(compiled.primitives)).toEqual(["Rating"])
    expect(compiled.catalog.module).toBe("@ds")
    expect(compiled.catalog.propsOf("Button")).toHaveProperty("variant")
    expect(render(compiled)).toMatchObject({
      children: [
        {
          type: "Button",
          props: { variant: "ghost" },
          commands: { onPress: { type: "submit", payload: { id: "a" } } },
        },
        { type: "Rating$Root" },
      ],
    })
    expect(() =>
      render(
        compileUiSdkView(guestSubmit.replace('"submit"', '"delete"'), options)
      )
    ).toThrow(/unknown or disallowed command "delete"/)
    expect(() =>
      render(compileUiSdkView(guest("<Button />".repeat(64)), options))
    ).toThrow(expect.objectContaining({ code: "NODE_LIMIT" }))
  })

  it("snapshots host commands and tree limits", () => {
    const payload: Record<string, PropSchema> = { id: prop.string() }
    const treeLimits = { maxNodes: 64 }
    const ui = createUiSdkCatalog({
      ...options,
      commands: { submit: { payload } },
      treeLimits,
    })
    payload.id = prop.number()
    treeLimits.maxNodes = 1_000
    expect(
      dispatchPress(compileUiSdkView(submit, { ui }))
    ).toHaveBeenCalledOnce()
    const compiled = compileUiSdkView(guestSubmit, { ui })
    expect(compiled.catalog).not.toBe(ui.catalog)
    expect(compiled.catalog.module).toBe("@ds")
    expect(() => render(compiled)).not.toThrow()
    expect(() =>
      render(compileUiSdkView(guest("<Button />".repeat(64)), { ui }))
    ).toThrow(expect.objectContaining({ code: "NODE_LIMIT" }))
  })
})

describe("extendProps", () => {
  it("adds props without changing the generated schema", () => {
    const extended = createUiSdkCatalog(options)
    const plain = createUiSdkCatalog({ allow: ["Button"] })
    expect(extended.catalog.propsOf("Button")).toHaveProperty("variant")
    expect(extended.catalog.propsOf("Button")).toHaveProperty("disabled")
    expect(plain.catalog.propsOf("Button")).not.toHaveProperty("variant")
  })

  it.each([
    [{ allow: ["Switch"] }, "Button"],
    [{}, "Missing"],
  ])("rejects an inactive or unknown part %#", (selection, part) => {
    expect(() =>
      createUiSdkCatalog({
        ...selection,
        extendProps: { [part]: { variant: prop.string() } },
      } as UiSdkCatalogOptions)
    ).toThrow(
      expect.objectContaining({
        name: "TypeError",
        message: `Cannot extend props of inactive part "${part}".`,
      })
    )
  })

  it.each(["disabled", "onClick", "className"])(
    "rejects a prop that collides with generated %s",
    (name) => {
      expect(() =>
        createUiSdkCatalog({
          allow: ["Button"],
          extendProps: { Button: { [name]: prop.optional(prop.string()) } },
        })
      ).toThrow(
        expect.objectContaining({
          name: "TypeError",
          message: `Extended prop "${name}" collides on part "Button".`,
        })
      )
    }
  )

  it("leaves forbidden prop names to catalog validation", () => {
    const ui = createUiSdkCatalog({
      allow: ["Button"],
      extendProps: {
        Button: { dangerouslySetInnerHTML: prop.optional(prop.string()) },
      },
    })
    expect(() =>
      render(
        compileUiSdkView(
          'export const View = () => <Button dangerouslySetInnerHTML="x" />',
          { ui }
        )
      )
    ).toThrow(/dangerouslySetInnerHTML/)
  })
})

describe("extra", () => {
  it("supplies a part that allow excludes", () => {
    const ui = createUiSdkCatalog({
      allow: ["Switch"],
      extra: {
        Button: {
          schema: { props: { label: prop.string() } },
          component: () => null,
        },
      },
    })
    const compiled = compileUiSdkView(
      'export const View = () => <Button label="Save" />',
      { ui }
    )
    expect(render(compiled)).toMatchObject({
      type: "Button",
      props: { label: "Save" },
    })
    expect(() =>
      render(
        compileUiSdkView("export const View = () => <Button disabled />", {
          ui,
        })
      )
    ).toThrow(/disabled/)
  })

  it("rejects an active part", () => {
    expect(() =>
      createUiSdkCatalog({
        allow: ["Button"],
        extra: { Button: { schema: {}, component: () => null } },
      })
    ).toThrow(/Extra component "Button" collides/)
  })
})

describe("prebuilt catalogs", () => {
  it.each([
    { extendProps: {} },
    { commands: {} },
    { treeLimits: {} },
    { module: "@ds" },
  ])("rejects inline catalog options alongside ui %#", (inline) => {
    const ui = createUiSdkCatalog()
    expect(() =>
      compileUiSdkView("export const View = () => null", { ui, ...inline })
    ).toThrow(
      expect.objectContaining({
        code: "INVALID_INPUT",
        message:
          "ui cannot be combined with allow, components, behaviors, extra, extendProps, commands, treeLimits, or module.",
      })
    )
  })
})
