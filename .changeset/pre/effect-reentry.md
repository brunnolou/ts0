---
"@ts0/core": patch
---

A `compileAsync` or durable effect may now call ts0 during its synchronous
part, before its first `await`: compile a program, call one, or start another
task. Hosts no longer need `await Promise.resolve()` as an effect's first line.
A synchronous root import still raises `REENTRY_FORBIDDEN`. `currentCallSpan()`
keeps the effect's call site after a nested program's host import returns.
