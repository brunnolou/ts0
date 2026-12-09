---
"@ts0/core": patch
"@ts0/react": patch
"@ts0/ai": patch
---

Rejected view-tool writes now return a `retry` note saying that nothing was
applied and that the intended change must be retried. `rejectedWrite` is
exported from `@ts0/ai/react` for hosts with their own tools. Enum prop errors
list the allowed values, and an unknown JSX component without a close match
asks to declare or import it.
