# @ts0/ui-sdk

## 0.3.0-beta.4

### Minor Changes

- 1ae5416: Add catalog options for UI SDK views and a snapshot adapter for streamed views.
  Incomplete prefixes that are missing the view export or a state export no longer
  emit preview errors.

### Patch Changes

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
- Updated dependencies [cf3a87f]
- Updated dependencies [c17286c]
- Updated dependencies [a8dccda]
- Updated dependencies [6626b02]
- Updated dependencies [6aab8f9]
  - @ts0/core@0.3.0-beta.3
  - @ts0/react@0.3.0-beta.3

## 0.3.0-beta.2

### Patch Changes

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
