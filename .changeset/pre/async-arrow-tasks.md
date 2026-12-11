---
"@ts0/core": patch
"@ts0/ai": patch
---

Accept `export const name = async (...) => ...` as an async task export, with a
block or concise body. Name the repair in every misplaced-await diagnostic, such
as `const result = await f(...)`, then use `result`. State the await rules in the
`run_ts_async` prompt.
