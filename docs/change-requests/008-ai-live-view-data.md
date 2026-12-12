# CR-008: Live view data in `@ts0/ai/react` (`createTs0ViewTools`)

- **Package:** `@ts0/ai`
- **Status:** Proposed
- **Estimate:** ~5 lines source, ~45 lines tests (plus mechanical updates to
  existing call sites)

## Problem

`createTs0ViewTools` reads `data` once, when it is created
(`packages/ai/src/react.ts:41`, `:68`). Every candidate view is metered
against that snapshot in `renderBudget` (`:84-92`). Many hosts load view data
asynchronously while a conversation runs, for example from an on-demand query
or a summary. These hosts face a choice. They can recreate the toolset on each
data change, which also discards `fullReads` read-before-edit tracking
(`:82`). Or they can accept that writes are metered against stale data, so the
admitted budget no longer predicts the rendered cost.

## Proposed design

Make `data` a getter, the single accepted form:

```ts
type Ts0ViewToolsOptions = {
  readonly catalog: Catalog
  /** Returns the data views render with. Read once per measured candidate. */
  readonly data?: () => Arg
  // ...unchanged
}
```

```ts
function renderBudget({ source, modules }) {
  const view = compile(source, { catalog, limits, modules })
  const value = data?.()
  return view.initialState === undefined
    ? view.renderWithMetrics(value).metrics
    : view.renderWithMetrics(value, view.initialState(value)).metrics
}
```

### Rules

- Call `data()` exactly once per `renderBudget` call. Pass the same value to
  `initialState` and `render`.
- Each `read_view`, `write_view`, `edit_view` and `edit_element` therefore
  measures against the data current at that call.
- The getter is synchronous. An async getter would let data change between
  measuring and committing a write, so admission would no longer describe
  what was committed. Hosts that load data asynchronously update the value
  the getter returns.
- If the getter throws, the failure follows the existing path through
  `formatRenderError` and `rejectedWrite`. A write is rejected and
  `document.commit()` is not called. A read reports a sanitized error.
- The value goes through the normal boundary conversion in
  `renderWithMetrics`. The getter adds no new path for host data.

### Rejected alternative

`data?: Arg | (() => Arg)` was rejected. It gives two accepted forms for one
input. `AGENTS.md` requires one, and pre-v1 there is no compatibility to keep.
Static data is written as `data: () => value`. List the change of form in the
PR.

## Security & layer invariants

- `react.ts` keeps its allowed externals (`scripts/check-imports.mjs`,
  `AI_EXTERNALS`). Nothing new is imported.
- Admission stays fail-closed: compile, then `renderWithMetrics` against the
  current data, then commit.
- The getter is never exposed to the model or the guest.

## Documentation impact

- `packages/ai/README.md`: update the signature at lines 35 and 57, and add one
  sentence on when `data` is read.
- `docs/limitations.md`: no change.

## Acceptance criteria & tests

1. A getter whose value changes between two `write_view` calls meters each
   write against the value current at that call. Fuel differs measurably for a
   view that maps over the data.
2. A stateful view calls the getter once per measurement, and `initialState`
   and `View` receive the same value.
3. A getter that throws rejects the write with a sanitized error,
   `document.commit()` is not called, and the toolset stays usable.
4. A toolset created once keeps read-before-edit tracking across data changes.
5. Existing tests pass after `data: value` becomes `data: () => value`.
6. `pnpm lint:imports`, `pnpm typecheck`, `pnpm build`, `pnpm test`,
   `pnpm check:api`, and `pnpm check:size` pass.
