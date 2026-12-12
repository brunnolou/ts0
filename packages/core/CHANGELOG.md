# @ts0/core

## 0.3.0-beta.4

### Patch Changes

- 81afac4: Reject direct calls to guest functions with the wrong number of arguments at
  compile time (`ARITY_MISMATCH`). Name the path of non-finite numbers and
  undefined array elements at the boundary, show the parent keys on nullish
  reads, and suggest replacements for unsupported members and missing globals.
  Views that reach for React hooks get a hint about the reducer model.
- b134969: Add `toFixed` and `toString` on numbers, `toString` on booleans and strings,
  string-search `replace` and `replaceAll`, and the array methods `flatMap`,
  `findLast`, `findLastIndex`, `with` and `toSpliced`. `for...of` iterates
  strings by code point. `Math` gains `sqrt`, `pow`, `exp`, `log`, `log2`,
  `log10`, `sin`, `cos` and `atan2`, `Number.isSafeInteger` is available, and
  `Math.PI`, `Math.E`, `Number.MAX_SAFE_INTEGER`, `Number.MIN_SAFE_INTEGER` and
  `Number.EPSILON` bind as constants.
- 4ffe863: A function whose header lost its `{` now fails at the header with
  `Expected "{" after the parameters of function "Name".` instead of at the
  stray `}` further down.
- 186a548: The guest reference now tells authors to write `export function View(data)`
  and states that default exports are not supported.
- 4470448: Reduce the size of the core bundle and avoid temporary allocations when
  compiling source, calling guest functions and building arrays and records.
- be2990b: Charge each container result once for its expanded tree size while retaining
  shared references in a live synchronous result. A call may return a smaller
  result under the same memory limit. An async task result and an effect reply
  cross by value, so a repeated reference arrives there as a separate copy.
  Meter scalar `String()` conversions. A journal from revision 4 fails with
  `JOURNAL_ENGINE` before any effect or append, so route outstanding runs to
  their original deployment.
- f0a94d9: `+`, template interpolation and arithmetic now accept only strings, numbers
  and booleans. A record, array, function, `undefined` or `null` operand fails
  with a `TYPE_ERROR` that names the fix, instead of silently producing
  `[object Object]`, `undefined` text or `NaN`. Explicit `String()`, `Number()`,
  `.join()`, `??`, comparisons and equality are unchanged.
- fa74f6c: Accept `while` and `for (;;)` loops with per-iteration `let` bindings, compound
  assignment (`+=`, `??=` and the rest) and `++`/`--` as statements on a local
  variable, the `**` operator, spread arguments in calls and return types on
  arrow functions. Host calls take at most 4,096 arguments. `import(...)` and
  `import.meta` now fail at the `import` token, and a dynamic import names the
  static named import as the fix.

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
