# CR-007: Host `prepare` hook for streamed views in `@ts0/react`

- **Packages:** `@ts0/react` (part 1), `@ts0/ui-sdk` (part 2: adapter only)
- **Status:** Proposed
- **Estimate:** ~45 lines source, ~120 lines tests
- **Order:** Part 1 has no dependency. Part 2 rebases onto CR-004 and CR-006
  (`view.ts`). Part 2 compiles without part 1, because its return value matches
  the hook's type structurally.

## Problem

`streamTsxView` (`stream.ts:567-665`) compiles each measured prefix through the
internal `compileView(text, options, { pending })` (`stream.ts:585`). It
compiles the final source through `compileView(source, options)`
(`stream.ts:653`). Some views need a host step before compilation. One example
is `compileUiSdkView` (`@ts0/ui-sdk`) for views that define guest primitives
with `@ts0/ui-sdk/guest` (`definePrimitive` and `createParts`). That function
does four things:

- It lowers `createParts` registrations into imports of a generated parts
  module (`view.ts:50-90`).
- It adds the `@ts0/ui-sdk/guest` and parts modules.
- It extends the catalog with each primitive's part schemas.
- It returns a per-compile React registry with the bridge renderers
  (`view.ts:283-302`).

`streamTsxView` cannot run that step, so every frame of such a view emits a
`frame-error` until the stream ends. Then the host recompiles the final source
itself. A `compile` hook that replaces `compileView` is not enough:

1. Frames compile in preview mode. Unresolved tags draw `pending`,
   `extraImports` are withheld so a preview never calls host functions, and the
   private `pendingExport` sentinel keeps pre-`View` frames silent
   (`compile-view.ts:162-200`). A replacement compiler would lose all three, or
   it would need preview mode made public.
2. Frame trees reference per-compile components, such as `Alias$Root`. The host
   needs the registry that produced each frame, and `ViewStreamEvent` carries
   only the tree.

## Proposed design

### Part 1: `prepare` in `@ts0/react`

The hook transforms compile inputs, and the stream keeps owning compilation:

```ts
type PreparedTsxView<C extends CatalogConfig = CatalogConfig> = {
  readonly source: string
  readonly catalog: Catalog<C>
  readonly modules?: Readonly<Record<string, string>>
  readonly jsxCallSites?: boolean
}

type StreamTsxViewOptions<
  C extends CatalogConfig = CatalogConfig,
  P extends PreparedTsxView = PreparedTsxView<C>,
> = CompileTsxOptions<C> & {
  // ...data, pending, signal
  /** Maps each complete-declaration prefix to the inputs to compile. */
  readonly prepare?: (source: string) => P
}

type ViewStreamEvent<C extends CatalogConfig = CatalogConfig, P = never> =
  | {
      readonly type: "frame"
      readonly tree: ValidatedTreeNode<C>
      readonly prepared?: P
    }
  | { readonly type: "frame-error"; readonly error: RenderErrorInfo }
  | {
      readonly type: "view"
      readonly view: CompiledTsxView<C>
      readonly tree: ValidatedTreeNode<C>
      readonly prepared?: P
    }
  | { readonly type: "error"; readonly error: RenderErrorInfo }
```

The rule in one sentence: the stream compiles `prepared.source` with its own
options, overridden by the `catalog`, `modules` and `jsxCallSites` fields that
`prepare` returns, and hands the host its `prepared` object back with the
result.

- `prepare` receives the same complete-declaration prefix that `frame()`
  compiles today. It runs after `tsxPrefixLength`, once per emitted frame and
  once at EOF.
- `prepared.source` must keep every line and column of the input, as
  `generatedSource` does with padding (`view.ts:74-81`). Diagnostics then
  point into the streamed text.
- `frame` and `view` events carry `prepared` only when `prepare` is set. The
  host renders with whatever registry it returned (`event.prepared.components`).
  No state is hidden between the hook and the event.
- Preview semantics are unchanged: `pending`, no `extraImports`, and the silent
  `pendingExport`. `pending` is still validated against `options.catalog`
  before the producer starts (`stream.ts:574`). Each frame resolves it in the
  prepared catalog. If it is missing there, the frame gets a
  `frame-error` with `INVALID_PENDING`.
- If `prepare` throws, a frame yields `frame-error` and EOF yields `error`.
  Both go through `formatRenderError`, so host error details are sanitized as
  today.
- The cost is zero when `prepare` is omitted. With `prepare`, it runs
  O(log n) times, because frame offsets grow geometrically
  (`next += max(FRAME_INTERVAL, end / 2)`).

### Part 2: `prepareUiSdkView` in `@ts0/ui-sdk`

Split `compileView` in `view.ts` at the point where it calls `compileTsxView`:

```ts
type PreparedUiSdkView = PreparedTsxView & {
  readonly components: ReactRegistry
  readonly primitives: Readonly<Record<string, CompiledGuestPrimitive>>
}

function prepareUiSdkView(
  source: string,
  options?: CompileUiSdkViewOptions
): PreparedUiSdkView
```

`compileUiSdkView(source, options)` becomes
`compileTsxView(prepared.source, { ...compileOptions, ...prepared })`, with
identical results and errors. That includes the `moduleName` span rewrite
(`view.ts:305-327`).

Host usage:

```ts
const events = streamTsxView(chunks, {
  catalog: ui.catalog,
  data,
  prepare: (source) => prepareUiSdkView(source, { ui }),
})
for await (const event of events) {
  if (event.type === "frame") {
    show(renderTree(event.tree, event.prepared!.components))
  }
}
```

## Security & layer invariants

- `stream.ts` adds no imports. `@ts0/core` and the import allowlists are
  unchanged.
- `prepare` is host code. It cannot widen what a guest reaches: a frame still
  compiles without `extraImports`, and every prepared catalog is validated by
  `defineCatalog`. `limits.maxSourceLength` applies to the streamed text, and
  core limits apply to the prepared compile.
- `streamTsxView` without `prepare` emits the same events as today
  (byte-for-byte, as checked by existing tests).

## Documentation impact

- `docs/limitations.md`: update the React streaming rows if they mention
  wrapper compilers. Add no new row.
- `packages/react/README.md` and `packages/ui-sdk/README.md`: the host usage
  example above.

## Acceptance criteria & tests

1. With `prepare` returning the input unchanged and `options.catalog`, the
   events equal those without `prepare`, plus `prepared` on `frame` and
   `view`.
2. A `prepare` that renames an identifier and pads its source keeps
   `frame-error` line and column pointing into the original text.
3. A `prepare` that throws gives `frame-error` on frames and `error` at EOF.
   Both are sanitized, and the stream keeps going after a frame error.
4. `pending` that is missing from a prepared catalog yields `INVALID_PENDING`
   as a `frame-error`.
5. These `@ts0/ui-sdk` cases pass:
   - A streamed view with one `createParts` primitive, declared before `View`,
     emits `frame` events (not `frame-error`) once `View` arrives.
   - Each frame's tree renders with `event.prepared.components`.
   - The final `view` equals `compileUiSdkView(source, { ui }).view` output for
     the same data.
6. `compileUiSdkView` tests pass unchanged after the split.
7. `pnpm lint:imports`, `pnpm typecheck`, `pnpm build`, `pnpm test`,
   `pnpm check:api`, and `pnpm check:size` pass.
