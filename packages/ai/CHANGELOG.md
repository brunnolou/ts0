# @ts0/ai

## 0.3.0-beta.4

### Patch Changes

- dc98392: A view script that reads `snippets` where it is unbound now learns that the
  host passes them as the exported task's first argument, and that helpers
  must receive them from the task.
- c7f2ae1: Let a custom guest reference define how catalog names enter scope. View tool
  instructions now distinguish focused reads from the full read needed for a rewrite.
  When an edit replaces a span with itself, the diagnostic lists every unchanged
  edit in the batch.
- Updated dependencies [81afac4]
- Updated dependencies [dc08c57]
- Updated dependencies [1ae5416]
- Updated dependencies [dac6aae]
- Updated dependencies [b134969]
- Updated dependencies [4ffe863]
- Updated dependencies [186a548]
- Updated dependencies [4470448]
- Updated dependencies [be2990b]
- Updated dependencies [acd7230]
- Updated dependencies [f0a94d9]
- Updated dependencies [fa74f6c]
  - @ts0/core@0.3.0-beta.4
  - @ts0/react@0.3.0-beta.4

## 0.3.0-beta.3

### Patch Changes

- 1a5cbaa: `replaceSourceSpan` rejects a replacement that would exceed `maxSourceLength`
  before it builds the output, including preserved line endings and edits to an
  unreachable library. It takes an optional `maxSourceLength`, and `edit_view`
  passes the tools' limit. The generated UI SDK catalog bounds `DatePicker`
  `months` to 1–12 and reserves `startName` and `endName` for the host.
- cf3a87f: Accept `export const name = async (...) => ...` as an async task export, with a
  block or concise body. Name the repair in every misplaced-await diagnostic, such
  as `const result = await f(...)`, then use `result`. State the await rules in the
  `run_ts_async` prompt.
- 6aab8f9: When `old_string` is not found, `edit_view` returns the closest saved text and
  its line range, or says to remove `12| ` line-number prefixes. A rejected
  write's `retry` note now says that nothing was saved. Prop errors say what the
  catalog admits without repeating the value: `{true}` for a string on a boolean
  prop, `{10}` for a string on a number prop, the catalog's spelling for a prop
  written with other case, hyphens or a namespace colon (`strokeWidth` for
  `stroke-width`), and to omit `xmlns` on a tag.
- Updated dependencies [cf3a87f]
- Updated dependencies [c17286c]
- Updated dependencies [a8dccda]
- Updated dependencies [6626b02]
- Updated dependencies [6aab8f9]
  - @ts0/core@0.3.0-beta.3
  - @ts0/react@0.3.0-beta.3

## 0.3.0-beta.2

### Patch Changes

- 60913d4: Rejected view-tool writes now return a `retry` note saying that nothing was
  applied and that the intended change must be retried. `rejectedWrite` is
  exported from `@ts0/ai/react` for hosts with their own tools. Enum prop errors
  list the allowed values, and an unknown JSX component without a close match
  asks to declare or import it.
- Updated dependencies [8cb3e98]
- Updated dependencies [60913d4]
  - @ts0/core@0.3.0-beta.2
  - @ts0/react@0.3.0-beta.2

## 0.3.0-beta.1

### Patch Changes

- Release the current ts0 beta, including guest modules and JSX editing, the AI SDK adapter, and the UI SDK component catalog and guest behaviors.
- Updated dependencies
  - @ts0/core@0.3.0-beta.1
  - @ts0/react@0.3.0-beta.1
