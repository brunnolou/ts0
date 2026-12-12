# @ts0/dom

## 0.3.0-beta.4

### Patch Changes

- f9f35b7: Blank keyboard and pointer payloads from outside the bound node. Supply the
  projected event as `TurnInput.event`, replacing `TurnInput.cancelable`, and
  explicitly opt in to cancellation when forwarding delegated events. Bound
  guest names in diagnostic messages.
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
- Updated dependencies [8cb3e98]
- Updated dependencies [60913d4]
  - @ts0/core@0.3.0-beta.2

## 0.3.0-beta.1

### Patch Changes

- Release the current ts0 beta, including guest modules and JSX editing, the AI SDK adapter, and the UI SDK component catalog and guest behaviors.
- Updated dependencies
  - @ts0/core@0.3.0-beta.1
