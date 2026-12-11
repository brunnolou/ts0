---
"@ts0/ai": patch
"@ts0/ui-sdk": patch
---

`replaceSourceSpan` rejects a replacement that would exceed `maxSourceLength`
before it builds the output, including preserved line endings and edits to an
unreachable library. It takes an optional `maxSourceLength`, and `edit_view`
passes the tools' limit. The generated UI SDK catalog bounds `DatePicker`
`months` to 1–12 and reserves `startName` and `endName` for the host.
