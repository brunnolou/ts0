---
"@ts0/ai": patch
---

A view script that reads `snippets` where it is unbound now learns that the
host passes them as the exported task's first argument, and that helpers
must receive them from the task.
