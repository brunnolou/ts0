---
"@ts0/core": patch
---

Charge each container result once for its expanded tree size while retaining
shared references in a live synchronous result. A call may return a smaller
result under the same memory limit. An async task result and an effect reply
cross by value, so a repeated reference arrives there as a separate copy.
Meter scalar `String()` conversions. A journal from revision 4 fails with
`JOURNAL_ENGINE` before any effect or append, so route outstanding runs to
their original deployment.
