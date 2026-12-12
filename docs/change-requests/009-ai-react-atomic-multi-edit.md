# CR-009: Atomic multi-edit batching in `@ts0/ai/react` (`edit_view`)

- **Package:** `@ts0/ai`
- **Status:** Proposed
- **Estimate:** ~55 lines source, ~110 lines tests

## Problem

In `packages/ai/src/react.ts` and `packages/ai/src/view-tool-schemas.ts`,
`edit_view` applies a single `{ old_string, new_string }` replacement and
immediately compiles and validates the candidate view before committing.

In practice, almost every non-trivial view change requires coordinated edits in
two or more places of the same file — for example:

- Adding a new JSX component call `<SummaryCard />` inside `View` and declaring
  `function SummaryCard()` below `View` (following streaming order).
- Adding a new state key in `initialState`, handling its action in `reducer`,
  and wiring the control in `View`.

Because each `edit_view` call must compile on its own, a model that adds the
call site before declaring the component (or vice versa) immediately fails with
`UNKNOWN_IDENTIFIER`, forcing avoidable retry loops and wasted tokens — or
tempting the model to rewrite the entire file through `edit_view` with a giant
`old_string`.

## Proposed design

Support an atomic `edits` list on `edit_view` in
`packages/ai/src/view-tool-schemas.ts` and `packages/ai/src/react.ts`:

```ts
const editItemSchema = z.object({
  old_string: z.string().min(1),
  new_string: z.string(),
  replace_all: z.boolean().optional(),
})

const editViewInputSchema = z.object({
  edits: z.array(editItemSchema).min(1).max(16),
  module: z.string().min(1).optional(),
})
```

### Rules

- **Single accepted form** (per `AGENTS.md`): `edit_view` takes `{ edits: [{ old_string, new_string, replace_all? }, ...], module? }`.
- **Sequential, atomic application:** apply each item in `edits` in order
  against an in-memory working copy of the file using `replaceSourceSpan`.
  - If edit index `i` fails (`EDIT_MATCH` / `SOURCE_LIMIT`), abort immediately
    without compiling or committing, and include the 0-based `editIndex` in the
    error message so the model knows which edit missed.
  - Enforce `limits?.maxSourceLength` on every intermediate and final result.
  - Reject a batch whose final source equals the original source (`EDIT_NOOP`).
- **Single compile & commit:** run `renderBudget()` and `document.commit()` once
  on the final combined source.
- **Guard against whole-file abuse:** keep `write_view` as the full-file path;
  update `edit_view`'s tool description to state clearly: use `edit_view` for
  1–16 targeted spans (applied atomically before compiling) and `write_view`
  (after `read_view({ full: true })`) for full-file rewrites.

## Security & layer invariants

- Stays entirely inside `packages/ai/src/view-tool-schemas.ts` and
  `packages/ai/src/react.ts`; zero new dependencies.
- Bounded to at most 16 edits per call, with `maxSourceLength` enforced after
  each step.
- Fail-closed: if any edit misses or the combined result fails compilation or
  catalog admission, the active document is untouched.

## Acceptance criteria & tests

1. A two-edit `edit_view` call that inserts `<BadgeCard />` in `View` and
   declares `function BadgeCard()` below `View` succeeds in one compile and one
   `commit`.
2. A single-item `edits: [{ old_string, new_string }]` call works identically to
   the prior single-span behavior.
3. A batch where edit #2 fails to match leaves the document untouched and
   reports `EDIT_MATCH` identifying edit index `1`.
4. A batch whose combined edits fail compilation returns the structured
   diagnostic without calling `commit`.
5. `edits` with 0 items or >16 items fails schema validation (`INVALID_TOOL_INPUT`).
6. `pnpm lint:imports`, `pnpm typecheck`, `pnpm build`, `pnpm test`,
   `pnpm check:api`, and `pnpm check:size` pass.
