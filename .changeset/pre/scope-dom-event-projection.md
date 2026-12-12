---
"@ts0/dom": patch
---

Blank keyboard and pointer payloads from outside the bound node. Supply the
projected event as `TurnInput.event`, replacing `TurnInput.cancelable`, and
explicitly opt in to cancellation when forwarding delegated events. Bound
guest names in diagnostic messages.
