# Story Studio API feedback

## Render budget

| Guest source                                     |      Peak memory | Fuel used |
| ------------------------------------------------ | ---------------: | --------: |
| Seed with handwritten wrappers before the rebase | 50,948 / 131,072 |    15,934 |
| Same seed plus the cooling-sites chart           | 52,070 / 131,072 |    16,975 |
| Seed with catalog JSX after the rebase           |  39,309 / 65,536 |    15,849 |
| Same seed plus the cooling-sites chart           |  40,208 / 65,536 |    16,880 |
| Step 3 seed with separate view and state inputs  |  37,526 / 65,536 |    16,030 |
| Seed with direct UI SDK catalog entries          |  39,591 / 65,536 |    15,524 |
| Seed with its components as guest code           |  40,447 / 65,536 |    15,895 |
| Same seed plus a guest SVG sparkline             |  41,280 / 65,536 |    16,880 |
| Same seed plus a guest SVG slope chart edit      |  43,217 / 65,536 |    17,509 |
| Seed in streaming order with section components  |  41,418 / 65,536 |    16,940 |

These are engine units from `Program.callWithMetrics` with the initial state.
The Step 3 seed uses 57.26% of the default memory budget. It peaks at 38,144
memory units with the table set to 2017 and all zones selected. The direct
UI SDK seed uses 60.4% at startup and 40,215 units with the same 2017 filters.
The guest component seed uses 61.7% at startup and 41,045 units and 18,699 fuel
with the same 2017 filters. Its figures, cards and controls now carry their
utility classes in the returned tree. The guest sparkline adds 833 memory units
and 985 fuel: 63.0% at startup, and 41,904 units and 19,687 fuel with the 2017
filters. A model edit that adds a three-series slope chart drawn in SVG still
leaves 34% of the memory budget, so the default limits hold a small guest chart.
The streaming-order seed moves each report section into its own guest
component. The extra calls cost 138 memory units and 60 fuel: 63.2% at
startup, and 42,042 units and 19,747 fuel with the 2017 filters. The default
limits are unchanged. `compileTsxView` uses the defaults of
65,536 memory units and 100,000 fuel. The Step 2 seed and edit peaked at 39,891
and 40,790 memory units with the same selection.

Scatter rows carry one series value per point. The table reuses its 24
filtered records because projecting away the unused year field increased peak
memory.

The metrics come from the same evaluation that produced the tree. A thrown
limit error carries no metrics for the rejected call. The tool reports the last
accepted evaluation's usage and caps, plus advice for retrying with less data. The `read_story` result also includes those metrics.

In the Chromium smoke run, the seed slider action took 2.00 ms including the
reducer, view, metrics evaluation, and CSS admission. The Step 2 smoke run took
2.2 ms for the same action. With metrics read from the same evaluation, one
run of the guest component seed took 1.50 ms.

## Resolved upstream

Step 3 moves export-pair validation, initializer calls, reducer calls, and
guest state canonicalization to `compileTsxView`. Story uses the returned frozen
snapshot directly and adds its own plain-object rule and 16 KiB UTF-8 cap.

`view.renderWithMetrics` returns the validated tree with the fuel and memory of
the same guest call, so Story no longer compiles the source a second time to
measure it. `view.sourceOf` returns the opening-tag position of an element in
that tree. Story's inspect mode uses it to point from the report to the source
line, including lines inside the story's own components.

Story registers Select, SegmentedControl, Slider, Switch, and their parts
directly. The catalog uses `within` for parts and `prop.nullable` for single
selections. Typed `prop.action(schema)` bindings deliver control values to the
guest reducer. Year selection, open state, and query are guest-owned. Reload
restores an open Year Select, and menu actions leave zone Undo history intact.

`renderTree` reports invalid control inputs through `onError`, which removed
Story's callback error context and the wrappers that adapted SDK props or
filtered `null`. The control test checks the admitted node and handler in
`onAction`'s origin. A headless test uses `actionFor` against the current tree
to validate the raw input before dispatching.

Nested catalog JSX reuses engine data and structural checks. The seed uses
catalog `<Article>` and `<Section>` directly, and the chat prompt no longer
asks the model to preserve the handwritten descriptor.

The generated guest reference used by the prompt now describes how JSX
normalizes `undefined` children to `null`. The seed needed no change for
this behavior.

## Streaming with `streamTsxView`

The browser already receives `write_story` input as it streams. `useChat`
reparses the partial JSON on each delta and keeps the growing `source` on the
tool part. In a test that streams the 17,423-character seed through the mock
model, the server route and `Chat`, each value extended the previous one, so
Story feeds only the appended text to `streamTsxView`. Frames render inert in
place of the report. The final write still goes through Story's own admission.

- The input arrives as a growing snapshot, not as chunks. Story writes a
  30-line push feed that turns each snapshot into appended text for the async
  iterable. Every host that previews tool input needs the same adapter.
- The final `view` event compiles and renders the whole source, and Story's
  write compiles and renders it again for admission. Story keeps the duplicate
  so that the last frame shows the whole proposal while the user reviews a
  change after web research. Admission cannot reuse the streamed view, because
  it also checks state size, classes and change marks.
- Every streamed program begins without `View`. The seed produced 11
  `frame-error` events (all `MISSING_EXPORT`) before `View` arrived,
  then 14 frames. Story ignores all frame errors, so it cannot tell a prefix
  that is not renderable yet from a frame that broke.
- The pending element follows catalog child rules. Scrolly admits only
  `figure` and `Step`, so a frame fails while a guest `Figure` inside it is
  pending. Adding `Pending` to Scrolly's allowed list would show it in the
  model-facing listing, so the seed declares its shared parts before the
  sections instead.
- `pending` must name a catalog component. Story filters `Pending` out of
  `list_components` by name, and a guest can still write `<Pending />`.
- A missing constant or helper fails a frame, so constants and helpers must
  precede `View`. In the seed, `View` starts at character 4,216, so the first
  visible frame comes after about a quarter of the source.
- Frames trail the text by up to a sixteenth of the source, about 1 KB for the
  seed, so the last section appears with the final `view` event. Streaming
  the seed in 64-character chunks took 80 ms in all in Vitest on Node 24.
  With Story's per-frame class admission, the 15 preview frames took 48 ms.

## API gaps

The estimates are in lines of source and tests.

| Package      | Wanted                                                                         | What the example uses                                                                                                                                                                     | Estimate                                                                                  |
| ------------ | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `@ts0/core`  | Include the budget ledger in memory and fuel exhaustion errors.                | The example supplies the last accepted view's metrics and limits. It can identify which limit the attempted edit hit.                                                                     | 40 source, 50 tests for partial call metrics on budget errors.                            |
| `@ts0/core`  | Group and aggregate year-by-zone rows with readable short reducers.            | Repeated filtering exhausted the default memory budget. The generator provides year-ordered inputs, and the guest makes one pass with local sums and counts.                              | 55 source, 60 tests for a metered grouping or keyed accumulation primitive.               |
| `@ts0/react` | Declare flat scalar records and scalar unions using built-in prop combinators. | A short custom validator checks each row key and cell.                                                                                                                                    | 65 source, 55 tests for record and union schemas.                                         |
| `@ts0/react` | Generate a model-facing catalog reference with public schema metadata.         | A helper records display types as schemas are built and enumerates the same component spec passed to `defineCatalog`.                                                                     | 90 source, 55 tests for public schema introspection and coverage of custom validators.    |
| `@ts0/react` | Locate a rejected descriptor anywhere in the returned tree.                    | The tool returns the position from `formatRenderError` when available. Diagnostics raised during final validation of plain descriptors can have no span.                                  | 100 source, 80 tests for source provenance from descriptor construction to validation.    |
| `@ts0/react` | Declare a bounded string pattern and a CSS colour with built-in prop schemas.  | Story writes its own SVG colour, path, points, transform and viewBox validators. A custom schema failure reports only a generic explanation, so the listing carries each expected form.   | 70 source, 80 tests for `prop.pattern` and `prop.color` with messages that name the form. |
| `@ts0/core`  | Format numbers for chart labels and coordinates.                               | Guest charts round with `Math.round(value * 10) / 10` and build strings by concatenation, because there is no `toFixed`. `Math.min(...values)` fails, so extremes use `reduce`.           | 60 source, 70 tests for a metered `toFixed`.                                              |
| `@ts0/react` | Feed `streamTsxView` from a growing snapshot, such as streamed tool input.     | A push feed in `story-preview.ts` yields only the text that extends the previous snapshot and ignores a snapshot that does not.                                                           | 30 source, 40 tests for a snapshot source helper.                                         |
| `@ts0/react` | Exempt the pending element from `children.allowed` and `within` in frames.     | The seed declares shared parts before the sections, so no guest component is pending inside Scrolly.                                                                                      | 25 source, 30 tests.                                                                      |
| `@ts0/react` | Stay silent for a frame whose source has no `View` yet.                        | Story ignores every `frame-error`.                                                                                                                                                        | 10 source, 15 tests.                                                                      |
| `@ts0/react` | Admit text children together with an allowed list of element children.         | `text`, `tspan`, `title` and `desc` use `children: true`, because `allowed` rejects text. Other catalog tags placed inside them pass validation and render as inert unknown SVG elements. | 20 source, 30 tests for a text option on `children`.                                      |

The SDK's Select `items` prop expects a mutable array in beta.23.
`prop.array` admits frozen arrays, so Story renders choices with `SelectItem`
children. Story keeps its own queue for CSS admission, revision checks, and
publication of accepted state.

## Compiled reducer integration

Story validates saved snapshots before publishing a tree. The public compiled
methods return canonical state from `initialState` and `reducer`, while
the package's snapshot restore is available through `Ts0View.defaultState`.
Story's manual admission queue still freezes decoded saved state locally.
The restore test checks that a saved record with a nested `__proto__` key
falls back to fresh state and preserves the saved source and conversation.

`MISSING_EXPORT` covers a missing `View` and either missing state export.
The write tool keeps the compiler's missing export name and adds the instruction
to export the two state functions together. Story checks separately for action
bindings on a stateless tree after catalog admission.

The core binder rejects
`export const initialState = shared` with “only functions can be exported”
even when `shared` names a guest function. A direct arrow wrapper,
`export const initialState = () => shared()`, works.

An oversized Select callback input (4,097 characters) reaches the preview alert
as `INVALID_ACTION_INPUT` through `onError`. The next valid invocation reaches
the reducer.

## Hybrid editing, callSites & capabilities dogfooding

Enabling `jsxCallSites` took one option. `view.sourceOf` resolved the seed
heading through `AfterSunset` and `Section`, and the same lookup followed an
entry → card → heading chain across two modules. The module specifier was
exactly the key needed to find its source. Both compile and stream accepted the
same registry. The seed stayed in its existing streaming order.

The edit functions handled source syntax and escaping. `setLiteralProp` preserved
literal types and handled a bare boolean and removal with `undefined`.
`replaceLiteral` round-tripped angle brackets, ampersands and quotes in a text
child. `renameElement` updated both tags. `removeElement` rejected a mapped
expression and protects neighboring text. Each returned ordinary TSX that fit
the same compile, catalog, CSS and history path as a Chat edit.

### Editor integration costs

- **From a rendered node to a writable handle.** `sourceOf` gives a point.
  The UI needs the tag name, exact snippet range and original opaque edit
  handle. Story holds provenance in a render-local map, reverses the
  nearest-first `callSites` for the breadcrumbs and joins every point to a
  handle by module, line and column. The base `SourceSpan` type omits
  `callSites`, so Story infers the full type from `sourceOf` to avoid erasing
  the trail in a callback. Source navigation and Chat also have to count the
  same Unicode and CRLF line breaks as the compiler. Repeated mapped rows can share the same source
  position and chain. A source edit there applies to the expression that
  creates every matching row. The chain describes creation, so a child
  written by a caller can render inside a component without gaining its frame.
- **Two parses to build one editor.** `jsxElements` finds elements including
  ones with zero literals. `jsxLiterals` parses the same file again and gives
  distinct element handles. Story joins them by position and passes the
  original handle back to each edit API. `capabilities.props` classifies
  attributes but leaves their typed values in `jsxLiterals`. A bare attribute
  is classified as literal and has no literal handle, so Story supplies
  `true`. Explicit `null` needs its own case. A spread or duplicate returns
  `props: null`, which also hides the list of known dynamic props. Fragment
  child literals are attributed to the enclosing named element. The host
  stays responsible for defining what qualifies as an inline text editor.
- **Capability checks are syntax preflights.** The public method is named
  `canRenameElement`. `canSetLiteralProp` checks a concrete value, and
  `canRemove` gives a boolean with no reason when removal would change
  adjoining text or the tag appears in an expression. The checks run the
  corresponding source edits, so opening a tag switcher reparses the full
  file for each candidate and clicking one repeats that check. Catalog
  requirements, guest component logic, render budgets and allowed CSS are
  checked during Story admission. For example, syntax allows deleting a
  required catalog attribute. Story consults its catalog metadata for known
  props and reports other admission failures without publishing the change.
  A guest component's untyped required prop can still disappear when its
  resulting view admits. The seed's `Section` title can become empty this way.
- **Handles and edits belong to one file snapshot.** The edit methods return
  the full changed file. They provide no changed range, handle for the
  rewritten element or revision token. Story guards writes with its own
  revision and reparses the changed file to keep the breadcrumb on the same
  opening-tag ordinal after a literal edit or rename. It clears the selection
  on removal. This is safe for those narrowly scoped operations. A general
  rewrite needs a fresh pick. The source edit errors can locate text in the
  inspected file, while the named module comes from Story's file selection.
- **Modules link cleanly but widen the host transaction.** The view's
  `modules` lists the transitively loaded keys. The editor needs the supplied
  registry, including sources that are currently unused. Story carries it
  through compile, streaming, undo, redo, saved reports, share links and
  assistant staleness. A change to a shared module recompiles and admits the
  whole view. Streamed frames expose their tree without a `sourceOf` function,
  so Story inspects only admitted revisions. Chat also needed explicit
  module selection in its edit tool so its exact snippet cannot target the
  wrong file. These are host responsibilities, but each one became visible
  as soon as the first module was editable.

### Possible upstream changes

| Change                                                                                                                                                                      |   Source |    Tests |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------: | -------: |
| Export a named JSX provenance type and document caller order and creation semantics on `sourceOf`.                                                                          | 15 lines | 15 lines |
| Expose one parse result with named elements, their owned literals and typed attribute classifications, including bare booleans.                                             | 75 lines | 70 lines |
| Expose a reason for blocked construction edits and allow an edit prepared by a capability check to be committed as source. Keep catalog and render admission with the host. | 70 lines | 65 lines |
| Return the changed range and the rewritten opening point alongside the updated file so an inspector can keep its selection.                                                 | 45 lines | 55 lines |
| Expose a provenance-capable view on stream frames if hosts need to inspect drafts.                                                                                          | 30 lines | 35 lines |
