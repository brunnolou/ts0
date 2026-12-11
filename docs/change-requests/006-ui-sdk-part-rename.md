# CR-006: Rename UI SDK parts for styled design systems in `@ts0/ui-sdk`

- **Package:** `@ts0/ui-sdk`
- **Status:** Proposed
- **Estimate:** ~40 lines source, ~100 lines tests
- **Depends on:** CR-004. `rename` is a schema option, so it lives in
  `defineUiSdkSchemas`. If CR-004 has not landed, add it to
  `UiSdkCatalogOptions` with the same rules.

## Problem

Styled libraries built on `@ui-sdk/react` often give compound parts different
names from the generated catalog. Some examples:

| Generated name     | Common styled name   |
| ------------------ | -------------------- |
| `TabsTab`          | `TabsTrigger`        |
| `TabsPanel`        | `TabsContent`        |
| `CollapsiblePanel` | `CollapsibleContent` |
| `AccordionPanel`   | `AccordionContent`   |

A host that wants guests, and models trained on those libraries, to write the
styled names has one route today. It excludes the part with `allow`, then
copies its generated schema by hand into `extra`. The copy then drifts on every
`@ui-sdk/react` upgrade. It also misses structural references. `TabsTabIcon` is
declared `within: ["TabsTab"]` (`catalog-generated.ts:3670`), so renaming
`TabsTab` alone leaves `TabsTabIcon` placeable only inside a part that no
longer exists.

## Proposed design

Add one schema option:

```ts
type UiSdkSchemaOptions = {
  // ...CR-004 fields
  /** Guest-facing names for active parts. */
  readonly rename?: Partial<Record<UiSdkComponentName, string>>
}
```

Host usage:

```ts
const schemas = defineUiSdkSchemas({
  allow: ["Tabs", "TabsList", "TabsTab", "TabsPanel"],
  rename: { TabsTab: "TabsTrigger", TabsPanel: "TabsContent" },
})
const ui = createUiSdkCatalog({
  schemas,
  components: { TabsTrigger: StyledTabsTrigger },
})
```

### Rules

The rule in one sentence: `rename` changes the name a guest writes for an
active part; schema options still key by generated name, and `components`
keys by catalog name.

- **Applied last.** First `allow` selects parts and `extendProps` extends them.
  Then each renamed part's schema is stored under its new name, and the
  generated name is removed. There is exactly one name per part.
- **References follow.** Every active part schema's `within` and
  `children.allowed` entries that name a renamed part are rewritten to the new
  name. The arrays are copied, so `uiSdkSchemas` is never mutated. `extra`
  schemas are host-authored, so they already use final catalog names and are
  not rewritten.
- **Fail closed with `TypeError`** in these cases:
  - A `rename` key is not an active part. The message matches the
    inactive-part message used by `extendProps` (`catalog.ts:31-35`).
  - A target does not match `/^[A-Z][A-Za-z0-9]*$/`. The uppercase start keeps
    it in `autoImport`. Excluding `$` keeps it disjoint from guest primitive
    names (`Alias$Part`, `view.ts:237`).
  - A target equals any active generated name, even one that is itself
    renamed. Swaps are therefore rejected.
  - A target equals an `extra` name or another target.
- **Renderers.** A renamed part defaults to its generated component.
  `createUiSdkCatalog` overrides are keyed by the catalog name (`TabsTrigger`),
  because the client pairs renderers with the catalog it receives.
- **Guest primitives.** `compileUiSdkView` builds `builtinImports` and
  `implicitImports` from the final schema names (`view.ts:214-224`), so guest
  primitives see renamed parts with no further change.

### Rejected alternative

Keeping both the generated name and the alias was rejected. It gives a second
accepted form for one input. It also doubles the model-facing component
listing, and it makes `within` checks ambiguous.

## Security & layer invariants

- `rename` changes names only. Prop schemas, `within` and `children` policies
  keep the same validators, and no part gains a parent or child it did not
  have.
- `catalog.ts` and `types.ts` change, and `view.ts` changes only if CR-004 has
  not landed. If CR-004 has not landed, add `rename` to the `ui`-mixing guard
  at `view.ts:136-151`. The import graph is unchanged.
- Zero cost when `rename` is omitted.

## Documentation impact

- `packages/ui-sdk/README.md`: one `rename` example.
- `docs/limitations.md`: no row. Swaps are rejected by design. The error
  message names the conflicting target.

## Acceptance criteria & tests

1. Using the `rename` from the host usage example above:
   - A guest `<TabsTrigger>` inside `<TabsList>` renders the generated
     `TabsTab` component.
   - `<TabsTab>` fails with an unknown component error.
   - `<TabsTabIcon>` is admitted inside `<TabsTrigger>`.
2. `uiSdkSchemas.TabsTabIcon.within` still deep-equals `["TabsTab"]` after
   renaming. The generated schemas are not mutated.
3. `extendProps: { TabsTab: { variant } }` combined with
   `rename: { TabsTab: "TabsTrigger" }` admits `variant` on `<TabsTrigger>`.
4. Each of these throws a `TypeError`:
   - Renaming an inactive part.
   - Target `"tabsTrigger"`.
   - Target `"Tabs$Trigger"`.
   - Target `"TabsList"` while `TabsList` is active.
   - A swap (`{ TabsTab: "TabsPanel", TabsPanel: "TabsTab" }`).
   - Two parts renamed to one target.
   - A target that equals an `extra` name.
5. `components: { TabsTrigger: Styled }` replaces the renderer.
   `components: { TabsTab: Styled }` throws, because the name is not in the
   catalog.
6. `compileUiSdkView` with a guest primitive that renders `<TabsTrigger>` from
   the catalog module compiles and renders.
7. `pnpm lint:imports`, `pnpm typecheck`, `pnpm build`, `pnpm test`,
   `pnpm check:api`, and `pnpm check:size` pass.
