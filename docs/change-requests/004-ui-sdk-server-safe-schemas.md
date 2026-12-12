# CR-004: Server-safe catalog schemas for `@ts0/react` and `@ts0/ui-sdk`

- **Packages:** `@ts0/react` (part 1), `@ts0/ui-sdk` (part 2)
- **Status:** Proposed
- **Estimate:** ~190 lines source (excluding regenerated output), ~170 lines
  tests
- **Order:** Land before CR-006 and the `@ts0/ui-sdk` part of CR-007. Both
  rebase onto the options shape defined here.

## Problem

Server code often needs a catalog but never renders it. Examples are an AI
route that builds `createTs0ViewTools` (`@ts0/ai/react`) to validate and meter
model-written views, or an endpoint that lists the components a model may use.
In a React Server Components (RSC) graph, such as a Next.js App Router Route
Handler, bundlers resolve `react` with the `react-server` export condition.
That build of React exports no `useState`, `useRef`, `useEffect` or
`useInsertionEffect` (checked against `react@19.3.1`,
`react.react-server.js`). Two `@ts0/*` entries fail there:

1. **`@ts0/react` root.** `packages/react/src/index.ts:7` re-exports
   `renderTree`, `SectionStream` and `Ts0View` from `react-adapter.ts`, which
   imports these hooks at runtime (`react-adapter.ts:1-11`). The build bundles
   every module into one `dist/index.js`
   (`esbuild src/index.ts --bundle`). Anything that imports `defineCatalog`,
   `prop` or `compileTsxView` therefore loads the hook imports. This includes
   `@ts0/ai/react` (`packages/ai/src/react.ts:2`). No other `@ts0/react`
   module imports React at runtime, and `scripts/check-imports.mjs` (lines
   306-312) already enforces that.
2. **`@ts0/ui-sdk` root.** `catalog-generated.ts` defines every part as
   `part(Component, schema)`. It imports 83 `@ui-sdk/react/*` component
   modules at runtime (lines 3-428) in the same module as the generated prop
   schemas. `bridge.ts:4` imports `createParts` from
   `@ui-sdk/react/primitive`. That module has no `"use client"` directive and
   imports React hooks. A server cannot build the catalog's schemas without
   loading React client components and the guest primitive bridge.

A host that wants server-side admission has two bad options. It can copy the
generated schemas into its own module, and the copy drifts with every
`@ui-sdk/react` upgrade. Or it can skip server-side validation.

## Proposed design

### Part 1: React-free `react-server` build of `@ts0/react`

Add `packages/react/src/server.ts`. It re-exports everything in `index.ts`
except `renderTree`, `SectionStream` and `Ts0View`. Resolve it with the
standard `react-server` condition, so every host keeps one import path:

```jsonc
// packages/react/package.json
"exports": { ".": { "react-server": "./src/server.ts", "default": "./src/index.ts" } },
"publishConfig": { "exports": { ".": {
  "types": "./dist/index.d.ts",
  "react-server": "./dist/server.js",
  "default": "./dist/index.js"
} } }
```

- Build both entries with `--splitting`, as `@ts0/core` does. Module state then
  lives in one shared chunk: `catalogs`, `elementSources` and `viewSources`
  are `WeakMap`s keyed by identity.
- In an RSC graph, importing `Ts0View` from `@ts0/react` fails at build time
  with a missing export. That is correct, because `Ts0View` needs hooks. Plain
  Node, edge and browser hosts resolve `default`, so their behavior does not
  change.
- `@ts0/ai/react` needs no change. Its `@ts0/react` import resolves to the
  server build in RSC graphs.

Rejected alternatives:

- **A `@ts0/react/catalog` subpath next to the root.** Every catalog symbol
  would then have two import paths.
- **Moving the adapter to a subpath.** This gives one path per symbol, but it
  rewrites about 65 import sites for no gain over the condition.

### Part 2: `@ts0/ui-sdk/schemas` and a single options shape

Split the generator output into two files. `scripts/generate-catalog.mjs`
emits both:

- **`catalog-schemas.ts`:** `uiSdkSchemas`, a frozen
  `Record<UiSdkComponentName, ComponentSchema>`. Its only runtime import is
  `prop` from `@ts0/react`, plus the helpers in `catalog-part.ts`. It keeps the
  compile-time prop-name check that `part()` performs today. It does that
  through `import type` of each `@ui-sdk/react/*` component, which is erased
  at runtime.
- **`catalog-generated.ts`:** `uiSdkComponents`, a frozen
  `Record<UiSdkComponentName, ComponentType<any>>`. It is the only module with
  runtime `@ui-sdk/react/*` imports.

Add a new entry, `packages/ui-sdk/src/schemas.ts`, published as
`@ts0/ui-sdk/schemas`. It moves every schema option out of
`createUiSdkCatalog`:

```ts
type UiSdkSchemaOptions = {
  readonly allow?: readonly UiSdkComponentName[]
  readonly extendProps?: Partial<Record<UiSdkComponentName, PropShape>>
  readonly extra?: Readonly<Record<string, ComponentSchema>>
  readonly commands?: CatalogConfig["commands"]
  readonly treeLimits?: TreeLimits
  readonly module?: string
}

type UiSdkSchemas = { readonly catalog: Catalog }

function defineUiSdkSchemas(options?: UiSdkSchemaOptions): UiSdkSchemas
```

`createUiSdkCatalog` then pairs schemas with renderers on the client:

```ts
type UiSdkCatalogOptions = {
  readonly schemas?: UiSdkSchemas // default: defineUiSdkSchemas()
  readonly components?: Readonly<Record<string, ComponentType<any>>>
  readonly behaviors?: readonly UiSdkBehaviorName[]
}
```

Host usage, with server and client in separate modules:

```ts
// ui-schemas.ts: server-safe, shared by the server and the client
import { defineUiSdkSchemas } from "@ts0/ui-sdk/schemas"
export const schemas = defineUiSdkSchemas({ allow, extendProps, extra })
```

```ts
// Server: route handler
const tools = createTs0ViewTools({ catalog: schemas.catalog, data })
```

```ts
// Client
const ui = createUiSdkCatalog({ schemas, components: { Badge: HostBadge } })
```

### Rules

- `defineUiSdkSchemas` applies `allow`, `extendProps`, `extra`, `commands`,
  `treeLimits` and `module` exactly as `createUiSdkCatalogConfig` does today
  (`catalog.ts:15-68`). That covers the inactive-part and prop-collision
  `TypeError`s and the deep copies of `extra` and `commands`. It returns a
  frozen object and records the resolved `CatalogConfig` in a module-private
  `WeakMap`, as `resolveUiSdkCatalog` does today.
- `createUiSdkCatalog({ schemas })` reuses `schemas.catalog` by identity. Use
  `ui.catalog === schemas.catalog`, so server admission and client rendering
  share one catalog by construction.
- `createUiSdkCatalog` throws a `TypeError` in these cases:
  - `schemas` was not created by `defineUiSdkSchemas`.
  - A `components` key is not a component of `schemas.catalog`.
  - An `extra` component has no renderer in `components`.
- Generated parts default to `uiSdkComponents[name]`.
- `compileUiSdkView` accepts either `ui` or the inline `schemas`,
  `components` and `behaviors` fields. The `ui`-mixing guard at `view.ts:136`
  shrinks to those three names.
- Remove the inline schema fields from `UiSdkCatalogOptions` in the same
  change. Pre-v1, this is the one accepted form. Describe the removal in the
  PR.

## Security & layer invariants

- `scripts/check-imports.mjs` adds the new files:
  - `@ts0/react` `server.ts` may import every module except
    `react-adapter.ts`.
  - `@ts0/ui-sdk` `schemas.ts` may import `catalog-schemas.ts`,
    `catalog-part.ts` and `types.ts`.
  - A reachability check, modeled on `checkAsyncLayers`, fails if either
    server entry's allowlist reaches `react-adapter.ts`, `catalog-generated.ts`,
    `bridge*.ts`, `view*.ts` or a runtime `@ui-sdk/react/*` or `react` import.
- In `uiSdkExternalPolicy`, `catalog-schemas.ts` gets `type` for
  `@ui-sdk/react/*` and `react`, and `runtime` for `@ts0/react`.
- Generated schemas stay the only source of UI SDK prop validation. The client
  cannot weaken them, because it receives the frozen catalog and adds only
  renderers.
- There is zero runtime cost for hosts that never import the new entry. Size
  checks add `@ts0/ui-sdk/schemas` with a `forbidden` pattern that matches
  `@ui-sdk/react` and `react-dom`. They also add `@ts0/react (react-server)`
  with a `forbidden` pattern for the adapter's hook names.

## Documentation impact

- `packages/react/README.md`: one paragraph on the `react-server` build.
- `packages/ui-sdk/README.md`: the server and client split example above.
- `docs/limitations.md`: one UI SDK row, kind Design.
  - Limitation: `compileUiSdkView` with guest primitives (`@ts0/ui-sdk/guest`)
    needs the client entry, because the bridge creates React parts.
  - Instead: validate guest-primitive views in a non-RSC server runtime or on
    the client.

## Acceptance criteria & tests

1. Resolve `@ts0/react` with `conditions: ["react-server"]` (Vite or esbuild in
   a test). The result exports `defineCatalog`, `prop`, `compileTsxView` and
   `streamTsxView`, and no `Ts0View`. A catalog from that build validates a
   tree rendered by the default build in the same process. This proves the
   shared chunk.
2. Bundle `@ts0/ui-sdk/schemas` with the `react-server` condition and with
   `@ui-sdk/react` marked as a missing module. The bundle succeeds, and
   `defineUiSdkSchemas({ allow: ["Button"] }).catalog` admits `<Button>` and
   rejects `<Input>`.
3. Generated `uiSdkSchemas` and `uiSdkComponents` have identical key sets. A
   parity test also asserts that `catalog-schemas.ts` has no runtime
   `@ui-sdk/react` import.
4. `createUiSdkCatalog({ schemas })` returns `ui.catalog === schemas.catalog`.
   It throws a `TypeError` for these inputs:
   - A forged `schemas` object.
   - An unknown `components` key.
   - An `extra` component without a renderer.
5. `createTs0ViewTools({ catalog: schemas.catalog })` admits and meters a view.
   `<Ts0View components={ui.components}>` renders the same view with the
   client catalog.
6. These existing tests pass after a mechanical migration to the
   `schemas`/`components` form: `extendProps`, `extra`, `commands`,
   `treeLimits` and `module` (CR-001).
7. `pnpm lint:imports`, `pnpm typecheck`, `pnpm build`, `pnpm test`,
   `pnpm check:api`, `pnpm check:size`, `pnpm check:consumer`, and
   `pnpm --filter @ts0/ui-sdk generate:catalog` (no diff) all pass.
