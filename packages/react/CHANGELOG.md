# @ts0/react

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
