---
"@ts0/core": patch
---

Charge each container result once for its expanded tree size while retaining
shared references in live results. A call may return a smaller result under
the same memory limit. Meter scalar `String()` conversions. Durable journals
use engine revision 5 for the updated accounting.
