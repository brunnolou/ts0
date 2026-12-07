# Changelog

## @ts0/core 0.3.0-beta.0

- String imports are inert element types (#35). In synchronous TSX, a string entry in `imports` builds an element descriptor in the VM and can be used only as a JSX tag. Calling one fails with `IMPORT_NOT_VALUE`, and a string entry with `jsx` off fails with `INVALID_INPUT`. `program.jsxElementSpan(node)` returns the source span of a JSX record built by that program.
- `undefined` JSX children evaluate to `null` (#31), within `maxValueDepth`.
- `isReusableData(value)` reports whether a value is engine output that can be reused without another structural check (#32).

## @ts0/core 0.2.0-beta.0

- Strict compile options (#10). Remove unknown keys in `CompileOptions` and `limits` and use the spelling suggested by `INVALID_LIMIT`.

## @ts0/dom 0.3.0-beta.0

- Requires `@ts0/core` 0.3.0-beta.0. No API change.

## @ts0/dom 0.2.0-beta.0

- Explicit attachment grants (#10). Pass a grant to every `attach` call and enable each needed flag. Use `FULL_SLOT_GRANT` for all four.
- Deny-by-default turn intents (#10). Set `allowedIntents` on turns that may emit effects.
- Checked scope and step inputs (#10). Supply finite non-negative integer policy budgets and return a plain `{ state, effects }` envelope with a dense effects array.
- Retriable driver flushes (#10). Handle the reported error and retry the current revision when appropriate. A command attempted before a driver failure runs at most once.
- Standalone host types and guest entry (#10). Import guest capabilities from `@ts0/dom/guest` and bind the module to `scope.imports`.

## @ts0/react 0.3.0-beta.0

- Removed the host action API (#40). Use `commands` in the catalog, `prop.command(allowed?)` on a component, and `onCommand` to handle host commands. Use `CatalogCommand` and handle `UNKNOWN_COMMAND`. Unknown top-level catalog keys are rejected.
- Guest actions carry reducer messages (#40). Use `prop.action(schema?)` and `onAction` to dispatch a guest-chosen type, an optional payload, and a checked control value when the handler declares a schema. An invalid value reports `INVALID_ACTION_INPUT` to `onError` in `renderTree` or `Ts0View` when supplied and throws at the control otherwise.
- Register compound React components directly. Use `within` to require an ancestor during catalog admission and `prop.nullable(schema)` for values and callback inputs that can be `null`.
- `onAction` and `onCommand` receive the admitted node and handler prop as their second argument. Use `actionFor(node, prop, value?)` to check a recorded control value and construct its action without a DOM.
- Guest reducer state in `Ts0View` (#42). Export `initialState` and `reducer` together and receive state in `View(data, state)`. Persist accepted snapshots with `onStateChange` and restore with `defaultState`. Narrow `CompiledTsxView` on `view.initialState` before calling `render`. Hosts can call the compiled methods, including `restoreState`, to own admission and publication. Streamed sections stay stateless.
- Catalog components are element types built in the VM (#35). `Catalog.imports` maps each component name to its tag, and catalog validation runs once on the returned tree.
- Ready slots stream independently of slower ones (#37).
- Requires `@ts0/core` 0.3.0-beta.0.

## @ts0/react 0.2.0-beta.0

- Typed registries and dispatch (#11). Provide each catalog component and use the inferred `CatalogAction` union. An action with a payload schema always carries its validated payload.
- Resolver attempt events (#11). Handle `widget-retry` in exhaustive event switches. Reuse the accepted `{ view, tree }` on `widget`.
- Stream slot and revision rules (#11). Use unique layout IDs matching `[A-Za-z0-9][A-Za-z0-9_-]*` and treat repeated sections as revisions of the same slot.
- Identity-based evaluation reuse (#11). Replace the input data reference when data changes. Component or callback changes reuse the evaluated tree.

## @ts0/style 0.1.0-beta.0

- Duplicate CSS properties in strings are rejected. Send one declaration per canonical property or provide a declaration map.
