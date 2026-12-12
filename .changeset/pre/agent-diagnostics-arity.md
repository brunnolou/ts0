---
"@ts0/core": patch
"@ts0/react": patch
---

Reject direct calls to guest functions with the wrong number of arguments at
compile time (`ARITY_MISMATCH`). Name the path of non-finite numbers and
undefined array elements at the boundary, show the parent keys on nullish
reads, and suggest replacements for unsupported members and missing globals.
Views that reach for React hooks get a hint about the reducer model.
