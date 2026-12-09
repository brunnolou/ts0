# @ts0/ai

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
