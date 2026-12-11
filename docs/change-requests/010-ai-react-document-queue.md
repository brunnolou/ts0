# CR-010: Per-document serialization queue in `@ts0/ai/react` (`createTs0ViewTools`)

- **Package:** `@ts0/ai`
- **Status:** Proposed
- **Estimate:** ~25 lines source, ~75 lines tests

## Problem

Vercel AI SDK's `generateText` and `streamText` execute multiple tool calls
emitted in a single assistant step concurrently by default. When
`createTs0ViewTools()` is wired with a server-owned `document` (or when a host
dispatches `execute()` without manually setting `toolCallConcurrency: 1`), two
write tools (`edit_view`, `edit_element`, `write_view`) in the same step both
call `document.read()` at the same revision. The first advances the revision;
the second fails with `STALE_VIEW` even though the model emitted a valid
sequence of non-conflicting edits.

## Proposed design

Serialize tool executions per `ViewDocument` inside `createTs0ViewTools()` in
`packages/ai/src/react.ts` using a `WeakMap<ViewDocument, Promise<void>>`:

```ts
const queues = new WeakMap<ViewDocument, Promise<void>>()

async function serialized<T>(
  target: ViewDocument | undefined,
  work: () => Promise<T>
): Promise<T> {
  if (!target) {
    return work()
  }
  const previous = queues.get(target) ?? Promise.resolve()
  let release!: () => void
  const next = new Promise<void>((resolve) => {
    release = resolve
  })
  const tail = previous.then(() => next)
  queues.set(target, tail)
  await previous
  try {
    return await work()
  } finally {
    release()
    if (queues.get(target) === tail) {
      queues.delete(target)
    }
  }
}
```

### Rules

- Calls targeting the same `ViewDocument` run strictly in FIFO invocation order.
- Calls targeting different `ViewDocument` instances (e.g., concurrent users on
  a server) never block each other.
- `list_components` (which does not touch a `ViewDocument`) is not queued.
- A rejection or failed tool call always releases the queue in `finally` so
  subsequent calls are never deadlocked.
- `document.commit(expectedRevision, next)` still enforces optimistic revision
  checks for external concurrent writers (e.g., user UI edits racing with an
  agent turn).

## Security & layer invariants

- Uses `WeakMap<ViewDocument, Promise<void>>`, so idle/discarded documents are
  garbage-collected with zero memory leaks.
- Zero external dependencies; zero impact on `scripts/check-imports.mjs`.
- Preserves existing `STALE_VIEW` protection when an external actor mutates the
  document between `read()` and `commit()`.

## Acceptance criteria & tests

1. Two concurrent `edit_view` calls fired via `Promise.all` against the same
   async `ViewDocument` execute sequentially and both succeed without
   `STALE_VIEW`.
2. A rejected write in call #1 releases the queue so call #2 still runs and
   succeeds.
3. Concurrent calls against two distinct `ViewDocument` instances proceed in
   parallel without blocking one another.
4. External mutation of the document between `read()` and `commit()` still
   returns `STALE_VIEW`.
5. `pnpm lint:imports`, `pnpm typecheck`, `pnpm build`, `pnpm test`,
   `pnpm check:api`, and `pnpm check:size` pass.
