# CR-003: Growing-snapshot stream adapter and silent pre-`View` frames in `@ts0/react`

- **Package:** `@ts0/react`
- **Status:** Proposed
- **Estimate:** ~45 lines source, ~80 lines tests

## Problem

Two friction points appear in every host that previews a streamed TSX view from
structured tool-call input (such as Vercel AI SDK `useChat` streaming
`write_view` arguments):

1. **Snapshot-to-chunk boilerplate.** Streaming tool-call parsers emit the
   growing `source` string as a whole snapshot on each delta (`"exp"`,
   `"export f"`, `"export function ..."`), whereas `streamTsxView()` consumes an
   iterable of incremental chunks (`TsxChunkSource`). Every host must reimplement
   an async-iterable push queue that slices appended suffixes and detects
   non-monotonic resets.
2. **Noisy `MISSING_EXPORT` `frame-error` events before `View` arrives.**
   Following the recommended streaming order (`initialState`, `reducer`,
   helpers/constants, then `View`, then page components), `streamTsxView` emits
   a `frame-error` with `code: "MISSING_EXPORT"` for every measured prefix
   completed before `export function View` (or before `reducer` arrives after
   `initialState`). Hosts are forced either to ignore all `frame-error` events
   (hiding genuine syntax or binding errors in early declarations) or to
   special-case `MISSING_EXPORT` string checks.

## Proposed design

### 1. `createSnapshotStream()` in `@ts0/react`

Export a small, zero-dependency push adapter compatible with `TsxChunkSource`:

```ts
type SnapshotStream = {
  readonly chunks: AsyncIterable<string>
  /** Push the latest full snapshot. Returns false if it does not extend the previous text or the stream has ended. */
  push(snapshot: string): boolean
  /** Mark the stream complete. */
  end(): void
  /** Abort with an optional error. */
  abort(reason?: unknown): void
}

function createSnapshotStream(): SnapshotStream
```

- When `snapshot` starts with the previously pushed text (`snapshot.startsWith(current)`), `push` enqueues only the appended suffix (`snapshot.slice(current.length)`) and wakes any pending consumer `next()`, returning `true`.
- Pushing an identical snapshot is a no-op returning `true`.
- When `snapshot` does not extend the previous text (or after `end()` / `abort()`), `push` does not emit corrupted text and returns `false` so the caller can cleanly restart `streamTsxView` with a fresh stream.
- Calling `iterator.return()` (e.g., when `streamTsxView` aborts via `AbortSignal`) ends the adapter and drops waiting resolvers cleanly without leaks.

### 2. Stay silent on pre-`View` `MISSING_EXPORT` frames in `streamTsxView`

In `packages/react/src/stream.ts`:

- During preview compilation (`frame(text)`), if `compileView` throws a
  `Ts0Error` with `code === "MISSING_EXPORT"` for the target `exportName` (or
  for the paired `reducer` / `initialState` export while the view is still
  streaming), skip yielding a `frame-error` event (emit nothing for that
  prefix).
- All other preview errors (syntax errors, `DUPLICATE_BINDING`, `UNKNOWN_IMPORT`,
  catalog errors, resource limits) still emit `frame-error` as before.
- At EOF, the final compile is unchanged: a genuinely missing `View` or
  unpaired `initialState`/`reducer` still terminates with `{ type: "error", error }` carrying `MISSING_EXPORT`.

## Security & layer invariants

- Lives purely in `@ts0/react` (`src/stream.ts` + `src/index.ts`), with zero
  new dependencies and zero impact on `@ts0/core` or `scripts/check-imports.mjs`.
- `streamTsxView` still enforces `limits.maxSourceLength` and deterministic
  frame offsets independent of chunking.
- Terminal EOF validation is completely unchanged (fail-closed).

## Documentation impact

- Update `docs/limitations.md` (React streaming rows regarding `MISSING_EXPORT`
  before `initialState`/`reducer`/`View` arrive) and `packages/react/README.md`
  with a short `createSnapshotStream` example.

## Acceptance criteria & tests

1. `createSnapshotStream`:
   - Pushing `"a"`, `"abc"`, `"abcdef"` yields `"a"`, `"bc"`, `"def"` and ends on `end()`.
   - Duplicate push `"abc"` emits nothing and returns `true`.
   - Non-extending push `"xyz"` returns `false` without corrupting emitted chunks.
   - Works directly as the first argument to `streamTsxView(stream.chunks, ...)`.
   - Cleanly settles when `streamTsxView` is aborted via `AbortSignal`.
2. `streamTsxView`:
   - A streamed view with helpers, `initialState`, and `reducer` preceding `View` emits zero `frame-error` events before `View` arrives, then emits normal `frame` events and the final `view`.
   - A genuine early syntax or binding error before `View` still emits `frame-error`.
   - A stream that finishes at EOF without `View` or without `reducer` still emits the terminal `error` event with `code: "MISSING_EXPORT"`.
3. `pnpm lint:imports`, `pnpm typecheck`, `pnpm build`, `pnpm test`,
   `pnpm check:api`, and `pnpm check:size` pass.
