# @ts0/react

## 0.3.0-beta.4

### Minor Changes

- dc08c57: Add host-only `catalog.describe()` with cached deeply immutable component and
  command descriptions, recursive property shapes, action event value schemas,
  admitted commands and listed binding sites. Add command `description` and
  component `unlisted` documentation metadata. Reject command allowlists naming
  unregistered commands at catalog creation. Existing lookups remain supported.
- 1ae5416: Add catalog options for UI SDK views and a snapshot adapter for streamed views.
  Incomplete prefixes that are missing the view export or a state export no longer
  emit preview errors.

### Patch Changes

- 81afac4: Reject direct calls to guest functions with the wrong number of arguments at
  compile time (`ARITY_MISMATCH`). Name the path of non-finite numbers and
  undefined array elements at the boundary, show the parent keys on nullish
  reads, and suggest replacements for unsupported members and missing globals.
  Views that reach for React hooks get a hint about the reducer model.
- dac6aae: List the closest catalog names first for an unknown component: a
  case-insensitive match, then a shared prefix, then edit distance.
- acd7230: Reject nullable and custom wrappers around handlers. Optional handler schemas
  still admit an omitted prop.
- Updated dependencies [81afac4]
- Updated dependencies [b134969]
- Updated dependencies [4ffe863]
- Updated dependencies [186a548]
- Updated dependencies [4470448]
- Updated dependencies [be2990b]
- Updated dependencies [f0a94d9]
- Updated dependencies [fa74f6c]
  - @ts0/core@0.3.0-beta.4

## 0.3.0-beta.3

### Patch Changes

- a8dccda: Guests can call `Array.from` with an array or an array-like object such as `{ length: 3 }`, with an optional map function. `prop.custom(schema, message)` shows a fixed host message when a custom schema rejects a prop value.
- 6626b02: Add `nodeAttributes` to `Ts0View`, `SectionStream` and `renderTree`. It returns
  `data-*` attributes for each rendered element, so a host can link the DOM back
  to its validated node and `view.sourceOf(node)` without wrapper elements. Other
  keys, non-primitive values and names that collide with a guest prop, action or
  command throw a `CatalogError`.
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
  - @ts0/core@0.3.0-beta.3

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
- Updated dependencies [8cb3e98]
- Updated dependencies [60913d4]
  - @ts0/core@0.3.0-beta.2

## 0.3.0-beta.1

### Patch Changes

- Release the current ts0 beta, including guest modules and JSX editing, the AI SDK adapter, and the UI SDK component catalog and guest behaviors.
- Updated dependencies
  - @ts0/core@0.3.0-beta.1
