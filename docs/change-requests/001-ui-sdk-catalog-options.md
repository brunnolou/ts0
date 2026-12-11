# CR-001: Catalog commands, tree limits, and host component schema extensions in `@ts0/ui-sdk`

- **Package:** `@ts0/ui-sdk`
- **Status:** Proposed
- **Estimate:** ~50 lines source, ~100 lines tests

## Problem

`createUiSdkCatalog()` constructs a `@ts0/react` `CatalogConfig` with only
`{ components: schemas }` (`packages/ui-sdk/src/catalog.ts`), which blocks three
common host needs when combining `@ts0/ui-sdk` with a styled component library
(for example, shadcn/ui built on `@ui-sdk/react` or an internal design system):

1. **No `commands`, `limits`, or `module` forwarding.** `defineCatalog` in
   `@ts0/react` accepts `{ module, components, commands, limits }`, but
   `UiSdkCatalogOptions` drops `commands`, `limits`, and `module`. Any host that
   needs catalog commands (`prop.command(...)`) or tuned tree bounds
   (`maxNodes`, `maxDepth`, `maxTextLength`) cannot use `createUiSdkCatalog` or
   `compileUiSdkView` (which also prevents using guest custom primitives from
   `@ts0/ui-sdk/guest`).
2. **Host component overrides cannot declare design-system props.** Passing
   `components: { Button: HostButton }` replaces the renderer while freezing the
   schema to `@ui-sdk/react`'s raw behavior props. Host design-system wrappers
   typically add styling props such as `variant` and `size` (enum schemas).
   Without extending the generated schema, guest views cannot pass those props.
3. **`extra` rejects names of unselected UI SDK parts.** `createUiSdkCatalog`
   checks `Object.hasOwn(catalogParts, name)` even when the host excluded that
   part via `allow`. A host wrapping a UI SDK component with a different part
   composition or custom schema cannot register it under that name in `extra`.

## Proposed design

Extend `UiSdkCatalogOptions` in `packages/ui-sdk/src/types.ts` and
`createUiSdkCatalogConfig` in `packages/ui-sdk/src/catalog.ts`:

```ts
type UiSdkCatalogOptions = {
  readonly allow?: readonly UiSdkComponentName[]
  readonly components?: Partial<Record<UiSdkComponentName, ComponentType<any>>>
  readonly extendProps?: Partial<Record<UiSdkComponentName, PropShape>>
  readonly behaviors?: readonly UiSdkBehaviorName[]
  readonly extra?: Readonly<
    Record<
      string,
      {
        readonly schema: ComponentSchema
        readonly component: ComponentType<any>
      }
    >
  >
  readonly commands?: CatalogConfig["commands"]
  readonly limits?: TreeLimits
  readonly module?: string
}
```

### Rules

- **Forward `commands`, `limits`, and `module`** into the `CatalogConfig`
  passed to `defineCatalog(config)` and keep them on `builtins.config` so
  `compileUiSdkView` preserves them when building an augmented catalog with
  guest primitives (`defineCatalog({ ...builtins.config, components: schemas })`
  in `packages/ui-sdk/src/view.ts`).
- **Additive `extendProps` only:**
  - Every key in `extendProps` must belong to the active (allowed) UI SDK parts;
    extending an unknown or excluded part throws `TypeError`.
  - Every prop name in `extendProps[part]` must not collide with an existing
    generated prop on that part (fail closed with `TypeError`), so generated
    UI SDK behavior and safety schemas cannot be weakened or overwritten.
  - Shallow-copy the part schema (`{ ...selected.schema, props: { ...selected.schema.props, ...addedProps } }`) without mutating `catalogParts`.
  - All added prop schemas are still validated by `@ts0/react`'s `defineCatalog`
    (blocking forbidden prop names such as `dangerouslySetInnerHTML`, `ref`,
    etc.).
- **Collision check on `extra`:**
  - Change the collision check from `Object.hasOwn(catalogParts, name)` to
    `Object.hasOwn(schemas, name)`.
  - Active UI SDK parts still cannot be overwritten by `extra`, while parts
    explicitly excluded via `allow` can be supplied through `extra` with a host
    schema and component.
- **No `ui` + inline option mixing:**
  - Update the guard in `packages/ui-sdk/src/view.ts` so passing `ui` alongside
    `extendProps`, `commands`, `limits`, or `module` throws `Ts0Error("INVALID_INPUT", ...)`, matching the existing guard for `allow`, `components`, `behaviors`, and `extra`.
  - Note: `limits` on `CompileUiSdkViewOptions` currently refers to core
    execution `Limits` (`CompileTsxOptions["limits"]`), whereas catalog tree
    limits are `TreeLimits` (`maxNodes`, `maxDepth`, `maxTextLength`). Keep the
    two distinct: name the catalog option `treeLimits?: TreeLimits` on
    `UiSdkCatalogOptions` so `CompileUiSdkViewOptions` (which intersects
    `UiSdkCatalogOptions` and `Pick<CompileTsxOptions, "limits">`) has zero name
    collision and one unambiguous meaning per field.

## Security & layer invariants

- `@ts0/ui-sdk` keeps its exact dependency boundary (`@ts0/core`, `@ts0/react`,
  peer `@ui-sdk/*`).
- Zero cost when `commands`, `treeLimits`, `module`, and `extendProps` are
  omitted.
- `extendProps` cannot replace or loosen generated UI SDK prop validators.
- Guest primitives compiled by `compileUiSdkView` continue to run under the same
  `treeLimits`, `commands`, and `module` as built-in components.

## Acceptance criteria & tests

1. `createUiSdkCatalog({ allow: ["Button"], commands: { submit: { payload: { id: prop.string() } } }, extendProps: { Button: { variant: prop.optional(prop.enum(["primary", "ghost"])) } }, treeLimits: { maxNodes: 64, maxTextLength: 8192 }, module: "@ds" })` compiles and renders a view using `variant` and a `submit` command, and enforces `maxNodes: 64`.
2. `compileUiSdkView` with both `@ts0/ui-sdk/guest` (`definePrimitive` + `createParts`) and catalog `commands` / `treeLimits` / `module` preserves all three in the compiled catalog.
3. `extendProps` throws `TypeError` when targeting an unselected part or colliding with an existing generated prop (e.g., `disabled` or `onClick` on `Button`).
4. `extra` succeeds for a component name excluded by `allow`, and still throws `TypeError` for a component name included by `allow`.
5. Combining `ui` with `commands`, `treeLimits`, `module`, or `extendProps` in `compileUiSdkView` throws `Ts0Error("INVALID_INPUT")`.
6. `pnpm lint:imports`, `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm check:api`, and `pnpm check:size` pass.
