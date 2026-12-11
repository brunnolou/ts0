---
"@ts0/react": patch
"@ts0/ai": patch
---

When `old_string` is not found, `edit_view` returns the closest saved text and
its line range, or says to remove `12| ` line-number prefixes. A rejected
write's `retry` note now says that nothing was saved. Prop errors say what the
catalog admits without repeating the value: `{true}` for a string on a boolean
prop, `{10}` for a string on a number prop, the catalog's spelling for a prop
written with other case, hyphens or a namespace colon (`strokeWidth` for
`stroke-width`), and to omit `xmlns` on a tag.
