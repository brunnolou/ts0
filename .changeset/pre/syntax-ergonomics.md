---
"@ts0/core": patch
---

Accept `while` and `for (;;)` loops with per-iteration `let` bindings, compound
assignment (`+=`, `??=` and the rest) and `++`/`--` as statements on a local
variable, the `**` operator, spread arguments in calls and return types on
arrow functions. Host calls take at most 4,096 arguments. `import(...)` and
`import.meta` now fail at the `import` token, and a dynamic import names the
static named import as the fix.
