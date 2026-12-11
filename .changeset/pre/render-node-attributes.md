---
"@ts0/react": patch
---

Add `nodeAttributes` to `Ts0View`, `SectionStream` and `renderTree`. It returns
`data-*` attributes for each rendered element, so a host can link the DOM back
to its validated node and `view.sourceOf(node)` without wrapper elements. Other
keys, non-primitive values and names that collide with a guest prop, action or
command throw a `CatalogError`.
