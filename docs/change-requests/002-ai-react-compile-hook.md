# CR-002: Host-supplied `compile` hook in `@ts0/ai/react` (`createTs0ViewTools`)

- **Package:** `@ts0/ai`
- **Status:** Proposed
- **Estimate:** ~20 lines source, ~65 lines tests

## Problem

`createTs0ViewTools` in `packages/ai/src/react.ts` validates and meters candidate
views inside `renderBudget()` by directly calling `compileTsxView(source, { catalog, limits, modules })`.

This prevents hosts that wrap or extend view compilation from reusing
`createTs0ViewTools`:

1. Hosts using `@ts0/ui-sdk` (`compileUiSdkView`) cannot allow models to author
   guest primitives (`@ts0/ui-sdk/guest`: `definePrimitive` + `createParts`)
   through `createTs0ViewTools`, because `compileTsxView` does not lower
   `createParts` registrations or inject `@ts0/ui-sdk/guest`.
2. Hosts that run additional deterministic compile-time or admission checks
   before accepting a tool write currently have to duplicate the tool router and
   source-editing glue instead of using `createTs0ViewTools` directly.

`@ts0/ai` must stay independent of `@ts0/ui-sdk` (and any other optional host
wrapper), so `@ts0/ai/react` should not import `@ts0/ui-sdk`.

## Proposed design

Add one optional `compile` callback to `Ts0ViewToolsOptions` in
`packages/ai/src/react.ts`:

```ts
type CompileViewInput = {
  readonly catalog: Catalog
  readonly limits?: Limits
  readonly modules?: Readonly<Record<string, string>>
}

type Ts0ViewToolsOptions = {
  readonly catalog: Catalog
  readonly data?: Arg
  readonly limits?: Limits
  readonly document?: ViewDocument
  readonly toolNames?: ViewToolNames
  readonly componentNotes?: readonly string[]
  readonly guestReference?: string
  readonly compile?: (
    source: string,
    options: CompileViewInput
  ) => CompiledTsxView
}
```

### Behavior

- Default `compile` is `(source, options) => compileTsxView(source, options)`.
- Inside `renderBudget({ source, modules })`, call `compile(source, { catalog, limits, modules })` instead of hardcoding `compileTsxView`.
- The returned `CompiledTsxView` goes through the exact same admission path:
  - stateless: `view.renderWithMetrics(data).metrics`
  - stateful: `view.renderWithMetrics(data, view.initialState(data)).metrics`
- Errors thrown by `compile` or render continue to pass through
  `formatRenderError(error)` and `rejectedWrite(...)`, keeping error reporting
  consistent and fail-closed.

### Example usage with `@ts0/ui-sdk` (host code, zero coupling in `@ts0/ai`)

```ts
const viewTools = createTs0ViewTools({
  catalog: ui.catalog,
  data,
  limits,
  compile: (source, { limits, modules }) =>
    compileUiSdkView(source, { ui, limits, modules }).view,
})
```

## Security & layer invariants

- `@ts0/ai` adds zero runtime or type imports from `@ts0/ui-sdk` (verified by
  `scripts/check-imports.mjs`).
- Zero cost when `compile` is omitted.
- Tool writes still require full compilation + `renderWithMetrics` admission
  before `document.commit()` is invoked.
- Arbitrary non-`Ts0Error` / non-`CatalogError` failures thrown inside a custom
  `compile` callback continue to be sanitized by `formatRenderError`.

## Acceptance criteria & tests

1. Omitting `compile` preserves existing behavior identically.
2. Providing a custom `compile` receives `{ catalog, limits, modules }` and
   uses the returned `CompiledTsxView` for both `read_view` budget reporting and
   `write_view` / `edit_view` / `edit_element` admission.
3. A `Ts0Error` or `CatalogError` thrown by `compile` (with a source span) is
   returned as a structured rejected write diagnostic (`code`, `message`,
   `line`, `column`) and `document.commit()` is not called.
4. A generic `Error` thrown by `compile` is sanitized through
   `formatRenderError` (never leaks raw host error details to the model).
5. `pnpm lint:imports`, `pnpm typecheck`, `pnpm build`, `pnpm test`,
   `pnpm check:api`, and `pnpm check:size` pass.
