---
"@ts0/core": patch
---

`+`, template interpolation and arithmetic now accept only strings, numbers
and booleans. A record, array, function, `undefined` or `null` operand fails
with a `TYPE_ERROR` that names the fix, instead of silently producing
`[object Object]`, `undefined` text or `NaN`. Explicit `String()`, `Number()`,
`.join()`, `??`, comparisons and equality are unchanged.
