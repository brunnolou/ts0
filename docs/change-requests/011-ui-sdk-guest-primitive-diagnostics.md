# CR-011: Accurate guest-primitive error spans and slot diagnostics in `@ts0/ui-sdk`

- **Package:** `@ts0/ui-sdk`
- **Status:** Proposed
- **Estimate:** ~50 lines source, ~95 lines tests

## Problem

Two diagnostic issues make guest-defined primitives (`@ts0/ui-sdk/guest`:
`definePrimitive` + `createParts`) harder to debug and repair:

1. **Misleading error spans for invalid props on guest-primitive parts.**
   In `packages/ui-sdk/src/view.ts`, `compileUiSdkView` generates an internal
   wrapper module (`@ts0/ui-sdk/view-parts`) whose entries look like:

   ```tsx
   Part: ({ children, ...props }) => (
     <Alias$Part {...props}>{children}</Alias$Part>
   )
   ```

   When a guest passes an unsupported prop (such as `onClick` on a slot that did
   not declare it), catalog validation attaches the span of `<Alias$Part>` inside
   the synthetic `@ts0/ui-sdk/view-parts` module (e.g., `line 2, column 168`)
   instead of the guest's `<Parts.Item ... />` call site in entry source. In
   diagnostics that drop or ignore the synthetic `module`, the reported line and
   column point at an unrelated or blank line in the guest file.

2. **Opaque duplicate-slot diagnostic.**
   In `packages/ui-sdk/src/view-source.ts`, `inspectRegistrations` throws
   `Ts0Error("INVALID_INPUT", "Expected distinct literal slot names and tags.")`
   without naming which slot name or tag failed validation (e.g., whether a slot
   name was duplicated, a tag was non-literal, or a tag was not on the allowed
   HTML tag list).

## Proposed design

1. **Attribute guest-primitive catalog error spans to the guest call site:**
   - When `compileUiSdkView` compiles a view with guest primitives, pass
     `jsxCallSites: true` (already done) and preserve call-site provenance so
     that when a catalog error originates in the synthetic `partsModule`
     (`span.module === "@ts0/ui-sdk/view-parts"`), `formatRenderError` / the
     admitted view wrapper remaps the span to the nearest enclosing non-synthetic
     call site in the guest source (`<Parts.Item ... />`)!
   - Never expose the internal `@ts0/ui-sdk/view-parts` module name or synthetic
     line/column in public error spans.
2. **Specific slot registration diagnostics in `packages/ui-sdk/src/view-source.ts`:**
   - Distinguish the concrete failure cases with clear, single-sentence messages
     pointing at the offending property span:
     - Duplicate slot name: `Duplicate slot "${slot}" in createParts().`
     - Non-literal tag value: `Slot "${slot}" in createParts() must map to a string literal tag.`
     - Disallowed tag name: `Slot "${slot}" uses unsupported tag "${tag}".`
     - Duplicate/invalid slot key shape: `Slot names in createParts() must be distinct literal identifiers.`

## Security & layer invariants

- Stays inside `packages/ui-sdk/src/view.ts` and `packages/ui-sdk/src/view-source.ts`
  (and `packages/react` only if span resolution needs call-site inspection — check
  whether `view.ts` can catch and remap `CatalogError` on `view.render` /
  `view.renderWithMetrics` directly without touching `@ts0/react`!).
- Never leaks internal synthetic module source text or host details in errors.
- Zero runtime overhead on views that do not use `@ts0/ui-sdk/guest`.

## Acceptance criteria & tests

1. Passing an invalid prop (e.g., `onClick={{ type: "x" }}`) to `<Parts.Item>`
   in a guest primitive view reports `INVALID_PROP` with `span.line` and
   `span.column` pointing at `<Parts.Item>` in the guest source (and
   `span.module === undefined`), never at `@ts0/ui-sdk/view-parts`.
2. Duplicate slot names, non-literal tag values, and unsupported tag names in
   `createParts(factory, { ... })` each produce a clear diagnostic naming the
   offending slot/tag at its exact source span.
3. `pnpm lint:imports`, `pnpm typecheck`, `pnpm build`, `pnpm test`,
   `pnpm check:api`, and `pnpm check:size` pass.
