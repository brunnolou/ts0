import type { Data } from "@ts0/core"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, expectTypeOf, it } from "vitest"
import {
  defineCatalog,
  prop,
  renderTree,
  resolveDashboardSlots,
  SectionStream,
  streamTsxSections,
  Ts0View,
  type Action,
  type Command,
  type Catalog,
  type CatalogCommand,
  type CatalogComponentProps,
  type CatalogRegistry,
  type ComponentSchema,
  type DispatchOrigin,
  type PropSchema,
  type ValidatedElementNode,
} from "../src/index.js"
import { compileStatelessView as compileTsxView } from "./compile-stateless-view.js"

const catalog = defineCatalog({
  components: {
    ActionButton: {
      props: {
        label: prop.string(),
        variant: prop.enum(["primary", "secondary"]),
        disabled: prop.optional(prop.boolean()),
        values: prop.optional(
          prop.array(prop.object({ count: prop.number() }))
        ),
        onPress: prop.optional(prop.command(["approve", "dismiss", "explain"])),
      },
      children: true,
    },
  },
  commands: {
    approve: {
      payload: { id: prop.number(), note: prop.optional(prop.string()) },
    },
    dismiss: {},
    explain: { payload: { note: prop.optional(prop.string()) } },
  },
})

type Props = CatalogComponentProps<typeof catalog, "ActionButton">
type AppCommand = CatalogCommand<typeof catalog>
type AppOrigin =
  typeof catalog extends Catalog<infer C> ? DispatchOrigin<C> : never

const components = {
  ActionButton({ label, variant, disabled, onPress, children }: Props) {
    return (
      <button className={variant} disabled={disabled} onClick={onPress}>
        {label}
        {children}
      </button>
    )
  },
} satisfies CatalogRegistry<typeof catalog>

const invalidComponents: CatalogRegistry<typeof catalog> = {
  // @ts-expect-error The catalog requires a string label.
  ActionButton: (props: { label: number }) => <button>{props.label}</button>,
}

const source =
  'export const View = () => <ActionButton label="Approve" variant="primary" onPress={{type: "approve", payload: {id: 1}}} />'
const view = compileTsxView(source, { catalog })
const chunks = ["```tsx main\n", source, "\n```\n"]

if (false) {
  const wrong = { ActionButton: (props: { label: number }) => props.label }
  // @ts-expect-error Ts0View infers the registry from the view's catalog.
  void (<Ts0View view={view} components={wrong} />)
  // @ts-expect-error A known catalog requires a complete registry.
  void (<Ts0View view={view} components={{}} />)
  // @ts-expect-error renderTree infers the registry from the tree's catalog.
  renderTree(view.render(), wrong)
  // @ts-expect-error The same registry contract applies to catalog.validateTree.
  renderTree(catalog.validateTree(null), {})
  // @ts-expect-error The validated command always has a payload.
  const approve: AppCommand = { type: "approve" }
  // @ts-expect-error A payload is emitted even if all of its fields are optional.
  const explain: AppCommand = { type: "explain" }
  // @ts-expect-error A command with no payload schema omits it.
  const dismiss: AppCommand = { type: "dismiss", payload: {} }
  void [approve, explain, dismiss]

  const obsoleteCatalog = { components: {}, actions: { apply: {} } }
  // @ts-expect-error The catalog only accepts the current top-level keys.
  defineCatalog(obsoleteCatalog)
  // @ts-expect-error Unknown keys in object literals also fail.
  defineCatalog({ components: {}, limit: {} })
}

it("infers component props and the command union in strict JSX", () => {
  expect(invalidComponents.ActionButton).toBeDefined()
  expectTypeOf<Props["label"]>().toEqualTypeOf<string>()
  expectTypeOf<Props["variant"]>().toEqualTypeOf<"primary" | "secondary">()
  expectTypeOf<Props["disabled"]>().toEqualTypeOf<boolean | undefined>()
  expectTypeOf<Props["values"]>().toEqualTypeOf<
    readonly { readonly count: number }[] | undefined
  >()
  expectTypeOf(prop.array<string>(prop.string())).toExtend<
    PropSchema<readonly string[]>
  >()
  expectTypeOf<Props["onPress"]>().toEqualTypeOf<(() => boolean) | undefined>()
  expectTypeOf<CatalogCommand<Catalog>>().toEqualTypeOf<Command>()
  expect(
    renderToStaticMarkup(
      <Ts0View
        view={view}
        components={components}
        onCommand={(command, origin) => {
          expectTypeOf(command).toEqualTypeOf<AppCommand>()
          expectTypeOf(origin).toEqualTypeOf<AppOrigin>()
          if (command.type === "approve") {
            expectTypeOf(command.payload.id).toEqualTypeOf<number>()
            expectTypeOf(command.payload.note).toEqualTypeOf<
              string | undefined
            >()
          } else if (command.type === "explain") {
            expectTypeOf(command.payload.note).toEqualTypeOf<
              string | undefined
            >()
          } else {
            expectTypeOf(command.type).toEqualTypeOf<"dismiss">()
            expectTypeOf(command.payload).toEqualTypeOf<undefined>()
          }
        }}
      />
    )
  ).toBe('<button class="primary">Approve</button>')
  expect(
    renderToStaticMarkup(
      <SectionStream
        catalog={catalog}
        slots={["main"]}
        stream={chunks}
        components={components}
        placeholder="Loading"
        onCommand={(command) => {
          expectTypeOf(command).toEqualTypeOf<AppCommand>()
        }}
      />
    )
  ).toBe("Loading")
  expect(
    renderToStaticMarkup(
      <SectionStream
        catalog={catalog}
        slots={["main"]}
        stream={chunks}
        components={components}
        placeholder={(id) => {
          expectTypeOf(id).toEqualTypeOf<string>()
          return `Loading ${id}`
        }}
        onCommand={(command) => {
          expectTypeOf(command).toEqualTypeOf<AppCommand>()
        }}
      />
    )
  ).toBe("Loading main")
})

it("preserves nullable parser input and output types", () => {
  const nullable = prop.nullable(
    prop.object({ count: (input) => Number(input) })
  )
  const catalog = defineCatalog({
    components: {
      Control: { props: { value: nullable, change: prop.action(nullable) } },
    },
  })
  type Props = CatalogComponentProps<typeof catalog, "Control">
  expectTypeOf<Props["value"]>().toEqualTypeOf<{
    readonly count: number
  } | null>()
  expectTypeOf<Parameters<Props["change"]>[0]>().toEqualTypeOf<{
    readonly count: Data
  } | null>()
})

it("keeps inferred commands on rendered, streamed, and resolved trees", async () => {
  function show(tree: ReturnType<typeof view.render>) {
    return renderTree(tree, components, {
      onCommand: (command) => {
        expectTypeOf(command).toEqualTypeOf<AppCommand>()
        if (command.type === "approve") {
          expectTypeOf(command.payload.id).toEqualTypeOf<number>()
        }
      },
    })
  }
  const slots = ["main"]
  const sections = streamTsxSections(chunks, { slots, catalog })
  expect((await sections.next()).value).toMatchObject({ type: "layout" })
  const section = await sections.next()
  if (!section.done && section.value.type === "section") {
    expect(renderToStaticMarkup(show(section.value.tree))).toContain("Approve")
  } else {
    expect.unreachable("Expected a compiled section")
  }
  const result = await resolveDashboardSlots({
    catalog,
    slots,
    generate: () => source,
    onEvent(event) {
      if (event.type === "widget") {
        expectTypeOf(event.view.render).toEqualTypeOf<typeof view.render>()
      }
    },
  })
  expectTypeOf(result.resolved.get("main")?.tree).toEqualTypeOf<
    ReturnType<typeof view.render> | undefined
  >()
  expect(
    renderToStaticMarkup(show(result.resolved.get("main")!.tree))
  ).toContain("Approve")
})

it("emits a payload with optional fields and omits it without a schema", () => {
  const tree = (type: "explain" | "dismiss") =>
    catalog.validateTree({
      type: "ActionButton",
      props: { label: "Command", variant: "primary", onPress: { type } },
      children: [],
    })
  expect(tree("explain")).toMatchObject({
    commands: { onPress: { type: "explain", payload: {} } },
  })
  expect(tree("dismiss")).toMatchObject({
    commands: { onPress: { type: "dismiss" } },
  })
  expect(tree("dismiss")).not.toHaveProperty("commands.onPress.payload")
})

it("infers raw handler inputs and delivers the parser output", () => {
  const decimal = (input: unknown): number => {
    if (typeof input !== "string" || !/^\d+\.\d+$/.test(input)) {
      throw new Error("Expected a decimal string.")
    }
    return Number(input)
  }
  const catalog = defineCatalog({
    components: {
      Input: {
        props: {
          onPress: prop.optional(prop.action()),
          onSlide: prop.action(prop.number()),
          onDecimal: prop.action(decimal),
          onForm: prop.action(
            prop.object({
              choice: prop.enum(["a", "b"]),
              enabled: prop.optional(prop.boolean()),
              decimals: prop.array(prop.optional(decimal)),
              urls: prop.array(prop.safeUrl()),
              label: prop.optional(prop.string()),
            })
          ),
        },
      },
    },
  })
  type Input = CatalogComponentProps<typeof catalog, "Input">
  expectTypeOf<Input["onPress"]>().toEqualTypeOf<(() => boolean) | undefined>()
  expectTypeOf<Input["onSlide"]>().toEqualTypeOf<(value: number) => boolean>()
  expectTypeOf<Input["onDecimal"]>().toEqualTypeOf<(value: Data) => boolean>()
  expectTypeOf<Input["onForm"]>().toEqualTypeOf<
    (value: {
      readonly choice: "a" | "b"
      readonly enabled?: boolean
      readonly decimals: readonly Data[]
      readonly urls: readonly string[]
      readonly label?: string
    }) => boolean
  >()
  const mixedCatalog = defineCatalog({
    components: {
      Decimal: {
        props: {
          onClear: prop.action(),
          onChange: prop.action(prop.array(decimal)),
        },
      },
    },
  })
  const view = compileTsxView(
    'export const View = () => <Decimal onChange={{type: "decimals"}} onClear={{type: "clear"}} />',
    { catalog: mixedCatalog }
  )
  type Decimal = CatalogComponentProps<typeof mixedCatalog, "Decimal">
  expectTypeOf<Decimal["onChange"]>().toEqualTypeOf<
    (value: readonly Data[]) => boolean
  >()
  const components = { Decimal: () => null }
  renderTree(view.render(), components, {
    onAction: (action, origin) => {
      expectTypeOf(action.value).toEqualTypeOf<readonly number[] | undefined>()
      expectTypeOf(origin.prop).toEqualTypeOf<string>()
      expectTypeOf(origin.node).toEqualTypeOf<
        Extract<ReturnType<typeof view.render>, ValidatedElementNode>
      >()
    },
  })
  renderToStaticMarkup(
    <Ts0View
      view={view}
      components={components}
      onAction={(action) =>
        expectTypeOf(action.value).toEqualTypeOf<
          readonly number[] | undefined
        >()
      }
    />
  )
  renderToStaticMarkup(
    <SectionStream
      slots={["main"]}
      stream={[]}
      catalog={mixedCatalog}
      components={components}
      onAction={(action) =>
        expectTypeOf(action.value).toEqualTypeOf<
          readonly number[] | undefined
        >()
      }
    />
  )
})

it("uses the general action type when component props are widened", () => {
  const control: ComponentSchema = {
    props: { onEdit: prop.action(prop.string()) },
  }
  const catalog = defineCatalog({ components: { Control: control } })
  const view = compileTsxView(
    'export const View = () => <Control onEdit={{type: "edit"}} />',
    { catalog }
  )
  const components = { Control: () => null }
  const tree = view.render()
  renderTree(tree, components, {
    onAction: (action) => expectTypeOf(action).toEqualTypeOf<Action>(),
  })
  renderToStaticMarkup(
    <Ts0View
      view={view}
      components={components}
      onAction={(action) => expectTypeOf(action).toEqualTypeOf<Action>()}
    />
  )
  if (false) {
    const narrow = (action: { type: "only"; value: number }) =>
      action.value.toFixed()
    // @ts-expect-error A widened component can deliver any action.
    renderTree(tree, components, { onAction: narrow })
    // @ts-expect-error A widened component can deliver any action.
    void (<Ts0View view={view} components={components} onAction={narrow} />)
  }
})

it("keeps optional object fields and array items in delivered action values", () => {
  interface Details {
    readonly count: number
  }
  const details = (input: unknown): Details => {
    if (typeof input !== "number") {
      throw new Error("Expected a count.")
    }
    return { count: input }
  }
  const row = prop.object({
    a: prop.optional(prop.number()),
    details: prop.optional(details),
  })
  const catalog = defineCatalog({
    components: {
      Control: {
        props: {
          onEdit: prop.action(row),
          onReplace: prop.action(prop.array(row)),
        },
      },
    },
  })
  const view = compileTsxView(
    'export const View = () => <Control onEdit={{type: "edit"}} onReplace={{type: "replace"}} />',
    { catalog }
  )
  type Row = { readonly a?: number; readonly details?: Details }
  type Value =
    (Row & Readonly<Record<string, Data>>) | (readonly Row[] & readonly Data[])
  const components = { Control: () => null }
  renderTree(view.render(), components, {
    onAction: (action) => expectTypeOf(action.value).toEqualTypeOf<Value>(),
  })
  renderToStaticMarkup(
    <Ts0View
      view={view}
      components={components}
      onAction={(action) => expectTypeOf(action.value).toEqualTypeOf<Value>()}
    />
  )
})
