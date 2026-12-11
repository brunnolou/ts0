# Change Requests

Generic, self-contained upstream improvements for `@ts0/*` packages discovered
while building and evaluating real host applications.

Each document is written for an independent agent to implement without context
from any specific host application. Proposals follow `AGENTS.md` (lean, fast,
clean for the host, single accepted form, strict layer separation, LOC estimates
for source and tests separately).

## Resolved requests

| ID  | Package       | Summary                                                                                                                            | Status      | Estimate (LOC)         |
| --- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------------------- |
| 001 | `@ts0/ui-sdk` | Forward `commands`, `treeLimits`, `module`, and `extendProps` in `createUiSdkCatalog`; scope `extra` collisions to active parts    | Implemented | ~50 source, ~100 tests |
| 002 | `@ts0/ai`     | Host compiler for `createTs0ViewTools`: superseded by `compileView` in PR #52; use it with `compileUiSdkView`                      | Superseded  | 0 source, ~40 tests    |
| 003 | `@ts0/react`  | Export `createSnapshotStream` for growing-snapshot producers and keep pre-`View` `MISSING_EXPORT` frames silent in `streamTsxView` | Implemented | ~45 source, ~80 tests  |

## Proposed requests

| ID  | Package                     | Summary                                                                                                                         | Status   | Estimate (LOC)          |
| --- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------- | ----------------------- |
| 004 | `@ts0/react`, `@ts0/ui-sdk` | React-free `react-server` build of `@ts0/react`; `@ts0/ui-sdk/schemas` with `defineUiSdkSchemas`, paired on the client          | Proposed | ~190 source, ~170 tests |
| 005 | `@ts0/react`                | `Ts0View` `children` render prop receives the rendered nodes and the admitted tree with its `CallMetrics`                       | Proposed | ~35 source, ~110 tests  |
| 006 | `@ts0/ui-sdk`               | `rename` gives active parts guest-facing names and rewrites `within` / `children.allowed` references                            | Proposed | ~40 source, ~100 tests  |
| 007 | `@ts0/react`, `@ts0/ui-sdk` | `prepare` hook for `streamTsxView` plus `prepareUiSdkView`, so streamed guest primitives preview without frame errors           | Proposed | ~45 source, ~120 tests  |
| 008 | `@ts0/ai`                   | `createTs0ViewTools` reads `data` through a getter, so every measured write uses current data                                   | Proposed | ~5 source, ~45 tests    |
| 009 | `@ts0/ai`                   | Atomic multi-edit batching (`edits[]`) in `edit_view` so coordinated call-site + declaration edits compile once                 | Proposed | ~55 source, ~110 tests  |
| 010 | `@ts0/ai`                   | Per-document serialization queue in `createTs0ViewTools` so parallel AI SDK tool calls never race into `STALE_VIEW`             | Proposed | ~25 source, ~75 tests   |
| 011 | `@ts0/ui-sdk`               | Remap synthetic `@ts0/ui-sdk/view-parts` catalog error spans to guest call sites and name failing slots/tags in `createParts()` | Proposed | ~50 source, ~95 tests   |

### Order and parallel work

- Run in parallel: CR-004, CR-005, CR-007 part 1, CR-008/009/010, and CR-011
  (coordinate `packages/ui-sdk/src/view.ts` with CR-004). CR-008/009/010 change
  `packages/ai/src/react.ts`, which PR #52 rewrites, so build them on PR #52.
- Run after CR-004: CR-006, CR-007 part 2, and CR-011. Both change `@ts0/ui-sdk`
  options or `view.ts`, so rebase them in order: CR-004, then CR-006, then
  CR-007 part 2, then CR-011.

## Implementation checklist for an independent agent

1. Read `AGENTS.md`, `scripts/check-imports.mjs`, and the target package's
   `README.md`, `src/`, and `test/` before editing.
2. Keep the solution generic — never reference a single host app or domain.
3. Update `docs/limitations.md` and package `README.md` in the same PR when
   behavior or capabilities change.
4. Run `pnpm format`, `pnpm lint:imports`, `pnpm typecheck`, `pnpm build`,
   `pnpm test`, `pnpm check:api`, and `pnpm check:size` (updating API snapshots
   where intentionally changed).
