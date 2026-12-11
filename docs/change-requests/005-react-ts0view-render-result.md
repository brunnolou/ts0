# CR-005: Expose the admitted tree and metrics from `Ts0View` in `@ts0/react`

- **Package:** `@ts0/react`
- **Status:** Proposed
- **Estimate:** ~35 lines source, ~110 lines tests

## Problem

`Ts0View` evaluates the view and admits the tree internally. That happens in
`StatelessView` (`react-adapter.ts:392-402`) and `StatefulView` (`:404-511`),
both through `renderView` (`compile-view.ts:105-117`). The admitted
`ValidatedTreeNode` goes straight into `useRenderedView` (`:344-390`), and the
host never sees it. The internal path calls `program.call`, not
`callWithMetrics`, so no `CallMetrics` exist either.

Some hosts must read the admitted tree on every render or state transition:

- Deriving bounded styles from guest `className` props.
- Recording render cost.
- Keeping an inspector index in sync with the DOM.

Today such a host calls `view.render(...)` or `view.renderWithMetrics(...)` a
second time for each state, which doubles VM work. It also needs the current
reducer state, which `Ts0View` keeps internal, so it has to mirror the state
through `onStateChange`.

The other option is to rebuild `Ts0View` on top of `renderTree`. That means
reimplementing these behaviors:

- Suspension retry budgets (`useViewEvaluation`, `:259-328`).
- StrictMode and pre-commit safety.
- `restoreState` recovery.
- The view revision key (`:513-536`).
- Observer teardown.

## Proposed design

Add one optional render prop to `Ts0ViewProps` (`types.ts:583`):

```ts
type Ts0ViewProps<C extends CatalogConfig = CatalogConfig> =
  CatalogRenderOptions<C> & {
    // ...existing props
    /**
     * Wraps the rendered view. Receives the React nodes and the admitted
     * tree with the metrics of the guest call that produced it. Called
     * during render, so keep it pure; run side effects in host effects.
     */
    readonly children?: (
      rendered: ReactNode,
      result: RenderResult<NoInfer<C>>
    ) => ReactNode
  }
```

Host usage:

```tsx
<Ts0View view={view} data={data} components={components}>
  {(rendered, { tree, metrics }) => (
    <HostObserver tree={tree} metrics={metrics}>
      {rendered}
    </HostObserver>
  )}
</Ts0View>
```

### Behavior

- **One evaluation path.** Add an internal `renderViewWithMetrics(view, data,
state)` to `compile-view.ts`. Store `measure` next to `render` in the
  `viewSources` entry (`compile-view.ts:357`). Implement it with
  `program.callWithMetrics` and the same `admit`. For a view without a
  `viewSources` entry, it falls back to the guarded `view.renderWithMetrics`.
  `StatelessView` and `StatefulView` always evaluate through it. The memoized
  `evaluated` value becomes `Result<RenderResult<C>>`, and `useRenderedView`
  renders `evaluated.value.tree`. The extra cost per evaluation is one frozen
  object with four numbers and one frozen wrapper (`boundary.ts:1307-1316`).
  Measure it with `pnpm bench:browser` before and after.
- **Stable identity.** `result` is the memoized evaluation object. Re-renders
  that do not re-evaluate pass the same `result`, so host
  `useMemo(..., [result.tree])` and effects keyed on it run once per
  evaluation.
- **Success only.** `children` is called only when evaluation and the React
  conversion both succeed. On error, `Ts0View` keeps today's
  `onError`/`fallback` behavior and skips `children`.
- **Host errors are host errors.** An exception thrown by `children`
  propagates to the nearest React error boundary. `fallback` does not catch
  it, because `fallback` covers guest failures only.
- **Suspense.** A suspended evaluation throws before `children` runs.
  `metrics` describe the settled call only. Each retry has its own fuel, so
  the metrics count only that call.
- Zero behavior change when `children` is omitted, apart from the measured
  metrics allocation.

### Rejected alternatives

- **`onRender(result)` in an effect.** Side effects are the host's to
  schedule. The effect timing cannot suit every host:
  - `useEffect` paints before derived styles exist.
  - `useInsertionEffect` cannot set state.
  - `useLayoutEffect` fires again when Suspense reconnects.

  It also never runs during server rendering, so styles derived from the tree
  could not be server-rendered. A render prop is pure, works in SSR and
  StrictMode, and lets the host choose its own effects.

- **Host-driven `renderTree`.** It duplicates the state, suspension and
  recovery machinery listed above.

## Security & layer invariants

- The change touches only `react-adapter.ts`, `compile-view.ts` and
  `types.ts`. The import graph is unchanged, and `react-adapter.ts` remains the
  only runtime React importer.
- The host receives only the admitted, frozen `ValidatedTreeNode` and frozen
  `CallMetrics`, which it can already get from `view.renderWithMetrics`. No
  raw guest value or unadmitted tree crosses the boundary.
- Fuel, memory and stack limits and the suspension limit (`MAX_SUSPENSIONS`)
  are unchanged.

## Documentation impact

- `packages/react/README.md`: a short `children` example next to the
  `nodeAttributes` section (around line 121).
- `docs/limitations.md`: no new row. `SectionStream` sections do not get
  `children` here.

## Acceptance criteria & tests

1. For a stateless view, `children` receives `rendered` and `result`. The
   `result.tree` deep-equals `view.render(data)`, and `result.metrics.fuelUsed`
   is greater than 0. A spy confirms the program is called once per data
   change.
2. For a stateful view, after `n` dispatched actions, `children` sees `n + 1`
   distinct `result` objects, and `view.render` is never called by the host.
3. When a parent re-renders with the same `view`, `data` and state, `children`
   gets the same `result` object by identity.
4. Under `<StrictMode>`, the evaluation count per distinct input matches
   today's count for the same tree. No extra VM call is made for `children`.
5. On a guest error with `fallback`, `children` is not called and `fallback`
   renders. When `children` throws, the error reaches a host error boundary,
   and `onError` is not called.
6. After a suspension resolves, `children` receives the settled tree once.
   SSR with `renderToString` calls `children` and includes its output.
7. Without `children`, existing `Ts0View` tests pass unchanged.
   `pnpm bench:browser` shows no regression beyond noise.
8. `pnpm lint:imports`, `pnpm typecheck`, `pnpm build`, `pnpm test`,
   `pnpm check:api`, and `pnpm check:size` pass.
