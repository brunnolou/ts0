# `@ts0/ui-sdk`

Give ts0 TSX guests a catalog of UI SDK components and let them define custom
interactive primitives. The host chooses which components and behaviors the
guest can use, and `@ts0/react` validates the rendered tree against the catalog.

## Install

```sh
pnpm add @ts0/ui-sdk @ts0/react @ui-sdk/core@0.1.0-beta.23 @ui-sdk/react@0.1.0-beta.23 react@19 react-dom@19
```

`@ui-sdk/core`, `@ui-sdk/react`, React 19, and React DOM 19 are peer dependencies.
Declare the `ui-sdk` layer before your app's layers to give your app's styles
cascade priority over the default component styles.

```css
@layer ui-sdk;
@import "@ui-sdk/core/web.css";
```

## Render a guest view

In the host, `createUiSdkCatalog` builds a reusable catalog and React registry.
Use `allow` to select component names and `behaviors` to select which behavior
helpers guest primitives may use. Omitting either option enables its defaults.
`compileUiSdkView` compiles TSX source with that catalog and returns the view and
the registry that `Ts0View` uses to render it.

**Host (React)**

<!-- consumer: ui-sdk.tsx -->

```tsx
import { Ts0View } from "@ts0/react"
import { compileUiSdkView, createUiSdkCatalog } from "@ts0/ui-sdk"

const ui = createUiSdkCatalog({ allow: ["Button"] })

export function Preview({ source }: { source: string }) {
  const { view, components } = compileUiSdkView(source, { ui })
  return <Ts0View view={view} components={components} />
}
```

**Guest (ts0 TSX)**

```tsx
export const View = () => <Button>Save</Button>
```

## Use your own React components

Pass a `components` map when building the catalog to use a host implementation
such as a shadcn/ui button. The override keeps the same guest-facing name and
prop schema. The host component should support the props and callbacks the
catalog admits.

**Host (catalog setup)**

```tsx
import { createUiSdkCatalog } from "@ts0/ui-sdk"
import { Button } from "@/components/ui/button"

const ui = createUiSdkCatalog({ allow: ["Button"], components: { Button } })
```

Use `extendProps` to add props that a host component accepts, such as
design-system `variant` or `size` props. Added props cannot replace a generated
prop, and every key must name a part that `allow` selects.

```tsx
import { prop } from "@ts0/react"
import { createUiSdkCatalog } from "@ts0/ui-sdk"
import { Button } from "@/components/ui/button"

const ui = createUiSdkCatalog({
  allow: ["Button"],
  components: { Button },
  extendProps: {
    Button: { variant: prop.optional(prop.enum(["default", "ghost"])) },
  },
})
```

Use `extra` to add host components or intrinsic tag wrappers by name. Each
entry supplies a `{ schema, component }` pair. Extra names must be distinct
from the selected UI SDK parts. A part that `allow` excludes can be supplied
through `extra` with a host schema.

`commands`, `treeLimits`, and `module` pass through to the `@ts0/react` catalog
as its `commands`, `limits`, and `module`. Guest primitive parts compiled by
`compileUiSdkView` share them. When you pass a prebuilt `ui` to
`compileUiSdkView`, set these options on `createUiSdkCatalog` instead.

## Define a guest primitive

`@ts0/ui-sdk/guest` is a virtual module available inside guest source. Use
`definePrimitive` to describe state, actions, and slots, then call `createParts`
in the view to map slots to elements. `compileUiSdkView` registers those parts in
the catalog and includes their renderers in the returned registry.

**Guest (ts0 TSX)**

```tsx
import { createParts, definePrimitive } from "@ts0/ui-sdk/guest"

export const primitive = () =>
  definePrimitive({
    name: "status",
    state: () => ({}),
    api: () => ({}),
    slots: (slot) => ({
      root: slot({ attrs: () => ({ role: "status" }) }),
    }),
  })

export function View() {
  const Status = createParts(primitive, { root: "span" })
  return <Status.Root>Ready</Status.Root>
}
```

To mount a guest primitive directly in host React, pass source containing the
`primitive` factory to `compileGuestPrimitive(source, { tags: { root: "span" } })`.
The result exposes React components under `parts`, such as `parts.Root`.

The frozen `semanticHtmlTags` inventory is shared by guest primitive tag
validation and hosts that expose semantic JSX. `semanticHtmlVoidTags` identifies
`br`, `col`, `hr` and `wbr`, which do not accept children. Admitting a tag does not
admit arbitrary attributes: primitive attributes remain restricted, including
refusal of IDs, label targets and link destinations. Hosts define their own bounded schemas
and trusted wrappers for those capabilities.
