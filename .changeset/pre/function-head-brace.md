---
"@ts0/core": patch
---

A function whose header lost its `{` now fails at the header with
`Expected "{" after the parameters of function "Name".` instead of at the
stray `}` further down.
