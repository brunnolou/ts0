# @ts0/core

## 0.3.0-beta.3

### Patch Changes

- cf3a87f: Accept `export const name = async (...) => ...` as an async task export, with a
  block or concise body. Name the repair in every misplaced-await diagnostic, such
  as `const result = await f(...)`, then use `result`. State the await rules in the
  `run_ts_async` prompt.
- c17286c: A `compileAsync` or durable effect may now call ts0 during its synchronous
  part, before its first `await`: compile a program, call one, or start another
  task. Hosts no longer need `await Promise.resolve()` as an effect's first line.
  A synchronous root import still raises `REENTRY_FORBIDDEN`. `currentCallSpan()`
  keeps the effect's call site after a nested program's host import returns.
- a8dccda: Guests can call `Array.from` with an array or an array-like object such as `{ length: 3 }`, with an optional map function. `prop.custom(schema, message)` shows a fixed host message when a custom schema rejects a prop value.

## 0.3.0-beta.2

### Patch Changes

- 8cb3e98: Check function and module binding limits during compilation, require LF or CR
  to end line comments, and validate durable manifest arguments before measuring
  the journal. Reevaluate React section seeds with the mount's current imports
  and limits, and bound repair diagnostics. Clear guest-owned DOM output when a
  slot loses write access and reject writable script and style attachments.
- 60913d4: Rejected view-tool writes now return a `retry` note saying that nothing was
  applied and that the intended change must be retried. `rejectedWrite` is
  exported from `@ts0/ai/react` for hosts with their own tools. Enum prop errors
  list the allowed values, and an unknown JSX component without a close match
  asks to declare or import it.

## 0.3.0-beta.1

### Patch Changes

- Release the current ts0 beta, including guest modules and JSX editing, the AI SDK adapter, and the UI SDK component catalog and guest behaviors.
