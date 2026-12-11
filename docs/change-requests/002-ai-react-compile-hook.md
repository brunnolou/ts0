# CR-002: Host compiler for `createTs0ViewTools` in `@ts0/ai/react`

- **Package:** `@ts0/ai`
- **Status:** Superseded by `compileView` in PR #52 (`programmatic-view-authoring`)
- **Estimate:** 0 lines source, ~40 lines tests, to port to PR #52

## Problem

`createTs0ViewTools` in `packages/ai/src/react.ts` checks and meters every
candidate view by calling `compileTsxView(source, { catalog, limits, modules })`
directly. A host that compiles views another way cannot reuse the tools. The
main case is `@ts0/ui-sdk`: `compileUiSdkView` lowers guest primitives
(`@ts0/ui-sdk/guest`: `definePrimitive` + `createParts`), and `compileTsxView`
does not. `@ts0/ai` must not import `@ts0/ui-sdk` to fix this.

## Resolution

PR #52 adds one optional `compileView` option to `Ts0ViewToolsOptions`. Both
the direct view tools and `run_view_script` use it:

```ts
readonly compileView?: (files: Omit<ViewSnapshot, "revision">) => {
  readonly view: CompiledTsxView
  readonly components?: ReactRegistry
  readonly styles?: ViewStyles
}
```

It covers everything this request asked for. It also covers two checks that a
compile-only hook cannot do:

- `styles(tree)` refuses an initial render after admission, before
  `document.commit()`.
- `components` lets the layout audit mount the views that the host compiled.

An earlier version of this request added a second, narrower `compile` option
that returned only a `CompiledTsxView`. That option was removed so that the
tools accept one form only.

### Usage with `@ts0/ui-sdk` (host code)

`CompiledUiSdkView` already has the shape that `compileView` returns
(`{ view, components, ... }`), so the host needs no glue code:

```ts
const viewTools = createTs0ViewTools({
  catalog: ui.catalog,
  data,
  limits,
  compileView: ({ source, modules }) =>
    compileUiSdkView(source, { ui, limits, modules }),
})
```

## Remaining work (on PR #52)

PR #52 tests `compileView` with one custom compiler. Port these cases from this
request:

1. Omitting `compileView` keeps `compileTsxView` with the catalog, limits and
   modules.
2. A stateful view returned by `compileView` is measured with
   `renderWithMetrics(data, view.initialState(data))`.
3. A `Ts0Error` or `CatalogError` thrown by `compileView` becomes a rejected
   write (`code`, `message`, `line`, `column`), and `document.commit()` is not
   called.
4. A generic `Error` thrown by `compileView` passes through `formatRenderError`,
   so raw host error details never reach the model.
