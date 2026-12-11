# Story Studio

Story Studio is an AI editor for a data story. The page starts with a finished
article about nighttime heat in a fictional city. Its single ts0 TSX guest groups
and aggregates 288 district observations for three charts, filters and sorts the
table, and selects the data for four scroll-driven steps. The host validates the
view against a catalog and draws it with React. All numbers are illustrative.

The catalog is not fixed. After the view, the source defines the report's own
components: a section, a figure, a stat card, a sparkline, three compound
controls, and one component per report section. They are plain guest TSX, like
the view. The assistant can edit, replace or remove them, or add new ones, with
the same tools it uses for the report. A local function named like a host
primitive replaces it. The host keeps only HTML and SVG tags and the components
that need real browser behavior.

```sh
pnpm install
pnpm --filter @ts0/example-story dev
```

The preview and source view work without a key. To enable chat, copy
`.env.example` to `examples/story/.env.local`, set `OPENAI_API_KEY`, then restart
Vite. The chat uses `gpt-6-luna` with low reasoning effort by default. Set
`OPENAI_MODEL` to override it. The API key stays in the server process.
The default model supports streaming and function calls.
[OpenAI model reference](https://developers.openai.com/api/docs/models/gpt-6-luna)

Use a loopback Vite listener for keyed chat. Binding Vite to all interfaces
or a LAN address disables the route, including for loopback clients. A reverse
proxy or tunnel that connects locally and forwards a loopback `Host` can still
expose the route. Keep keyed chat off forwarded endpoints. Set a provider
spend limit for the key or project. The route caps request bodies at 1 MiB.

The public demo serves chat through the root Vercel Function at `/api/chat`.
Set `OPENAI_API_KEY` as a production secret and connect a private Vercel Blob
store for the quota. Configure the project's Firewall to allow 20 requests per
IP per 10 minutes for POST requests matching `^/api/chat/?$` and return 429 over
that limit. The function reserves at most 300 model calls per UTC day across all
visitors.
Each tool continuation counts as one call. The hosted route uses Luna and caps
request bodies at 256 KiB, model output at 8,192 tokens, and built-in web tool
calls at two per response. The quota reserves $0.30 per call against a
$90 daily budget, including web search and Luna's long-context cache writes.

The assistant can search the web and open public pages through OpenAI's built-in
web search tool. Its replies link to sources. Attach one PNG, JPEG, or WebP of
up to 10 MB per message. The browser resizes the image before sending it and
keeps the most recent image with the conversation in this browser. The browser
sends the most recent turns that fit the request limit. After the assistant uses
web sources, review proposed report changes before applying them.

The AI SDK handles streaming and client tool calls. Recharts provides the three
responsive chart types, axes and tooltips. UI SDK supplies keyboard-accessible
controls with its default stylesheet, and Tailwind v4 handles shell layout and
spacing through its Vite plugin. The guest uses semantic HTML and Tailwind
utilities generated in the browser by UnoCSS Mini. Charts, UI SDK control
parts, the data table and scrolly steps use the host catalog. Figures, stat
cards, sections and the compound controls built from those parts are guest
components in the source.

Select several zones, then use **Undo last filter change** to restore the
previous zone selection. The seed retains up to 20 zone changes. Sorting,
scrolling and the other controls leave that history intact.

**Source** shows the accepted source with live editing. Lines that produced the
elements changed by the last assistant edit are marked in the gutter. **Reset**
restores the seed and its initial state, as a new version that **Undo** can
take back. Studio saves the version history, the current version and the
conversation together in the current browser. If a save is refused, the live
story still updates and reload uses the last successful save. Reload first
tries the current version's source with its saved state, then that source with
fresh state, then the seed. Storage format 6 adds the history. Earlier saves
open the seed with a fresh conversation.

Story Studio uses [`@ts0/ai/react`](../../packages/ai/README.md) for view authoring schemas, source reads, JSX edits, and selection context. The browser applies edits through Story Studio’s catalog, history, and review flow.

## Guest state

Interactive stories export `View({ datasets }, state)` and the pair
`initialState({ datasets })` and `reducer(state, action)`. Display-only stories
export `View({ datasets })`. All exports are synchronous. Modules can import
inert catalog tags. The initializer and reducer return plain JSON objects, and
the reducer returns the full next state. Studio uses the compiled view's frozen
state snapshots and caps the serialized state at 16 KiB of UTF-8.

Bind a control with a descriptor such as
`onValueChange={{ type: "setYear" }}`. The guest chooses the type and optional JSON
payload. The reducer receives `{ type, payload?, value? }`. Story registers
`Select`, `SegmentedControl`, `Slider`, `Switch`, and their parts directly.
Select and SegmentedControl pass a string or `null` to `onValueChange`. Select's
`onOpenChange` and `onQueryChange` also update guest state, so the Year list can
reopen on reload. Slider's `onValueChange` passes a number and Switch's
`onCheckedChange` passes a boolean. DataTable's `onSort` passes the clicked column's field name.
Scrolly's `onStep` passes the observed step ID. Button's `onPress` takes no
value.

Studio processes actions in order against the latest state of the source
revision that rendered the control. It commits state and preview only after
the reducer, view and class checks pass. An invalid action or state change
keeps the previous preview and displays the diagnostic.

## Chat tools

- `read_story({})` returns the entry's top-level declaration outline, available module names, and the render budget. Pass `full: true` to read the full numbered entry source and shared modules. Pass `declaration` or `offset` and `limit` for a focused read. Pass `module` to read a shared file by its specifier.
- `edit_element({ line, column?, expected_tag, module?, action, ... })` edits a JSX element at its opening tag. It can set or remove a literal prop, replace a single literal text child, rename a tag, replace the element with JSX, or remove it. Supply the current tag name and include the column when several elements start on the same line. The result gives the file’s line count change and the updated element’s line range when it remains in the source.
- `edit_story({ old_string, new_string, replace_all?, module? })` replaces one exact match by default, or every match when `replace_all` is true. Copy source without the line-number prefixes.
- `write_story({ source })` replaces the entry source after `read_story({ full: true })`. All three edit tools use the same validation and keep compatible interaction state.
- `list_datasets` and `describe_dataset(name)` report fields, types, units, row counts, and sample rows.
- `list_components` generates a usage line per host primitive from the view catalog, with notes on composing them in guest components.
- `run_view_script({ source, snippets? })` runs one bounded `@ts0/ai` view script over a draft of the story. It can make several dependent edits, then mount the draft in an off-screen frame to audit its layout, interact with it and capture screenshots. The story changes once, when the script calls `commit()` and returns. That commit goes through the same checks and review as a write, and it is stale only when the story changed since the script read it. Only the newest screenshots stay in the chat history.

Rejected writes return the diagnostic to the assistant and keep the last
accepted source, state and preview. The assistant uses class diagnostics to
repair the proposal and retry. The tools execute in the browser.

## Edits keep your place

An accepted assistant edit keeps the reader's filters, selections and open
menus. Each key of the new program's initial state keeps its previous value
when that key existed in the previous state with the same JSON type. Any other
key takes the new initial value, and a removed key is dropped. The merged state
goes through the usual state checks, render and class checks. A class error in
the retained state sends the proposal back for repair. Other state or render
failures in that state fall back to the new initial state.
The tool result tells the model which happened. **Reset** and saved or shared
snapshots keep their own state as before.

The rule is shallow and looks only at types, so a key can keep a value whose
meaning changed. If an edit renames the table's `hotNights` column field, a
kept `sort: "hotNights:desc"` sorts by a field that no longer exists. If it
drops 2024 from the year list, a kept `year: "2024"` stays selected although
the list no longer offers it. A kept
object keeps its old inner keys. To reset such a key, the model renames it or
changes its type.

## Versions

Each accepted assistant write or edit, and each **Reset**, adds a version: the
source, its interaction state, and the tool call that produced it. **Undo** and
**Redo** in the toolbar, or Cmd/Ctrl+Z and Shift+Cmd/Ctrl+Z outside text
fields, move between versions. A version remembers the state you left it with.
A new version after an undo drops the versions you undid. In the chat, the
turn that produced the current version says **Current version**, and other
turns whose versions are still in the history offer **Restore this version**.

Moving to a version runs the same compile, render, state and class checks as
an edit. If its saved state no longer admits, it opens with fresh state. If its
source no longer admits, undo and redo pass over it and say so, and restoring
it shows the error and changes nothing.

The history keeps the 50 newest versions and at most 512 KiB of UTF-8 source
and state, and drops the oldest first. The current version is never dropped.
A share link carries only the current version.

If the accepted files differ from the model's last read or write, the edit
tools return `STALE_SOURCE`. Sending a current selection or reading a source
slice gives the model enough context for targeted edits. Replacing the entry
source requires a full read of the accepted files. Reload preserves freshness
only when the model had that full context.

## Streaming writes

The report updates while the assistant writes it. The AI SDK streams each tool
call's input to the browser, where `useChat` keeps the partially parsed
`write_story` input on the tool part while its state is `input-streaming`. The
studio passes the growing `source` to `streamTsxView` from `@ts0/react`. After
each completed top-level declaration, the report shows a frame of the source so
far. A section component that is not written yet draws the catalog's `Pending`
block. The toolbar says **Writing the report…** until the source is complete.

A frame is only a preview. It is inert, it renders with the source's initial
state, and it never changes the accepted source, state, storage or change
marks. When the input is complete, the browser checks the full proposal. An
accepted write replaces the draft. A rejected write, a declined change or a
stopped response brings back the last accepted report.

If the current request used web research, the browser shows the validated
preview with **Apply change** and **Decline change**. Applying it commits the
previewed version with its validated interaction state. Finish any text edit
in progress before reviewing the preview. If the story changes before you
apply, the assistant reads the current source and prepares a new proposal.

The seed follows the order that gives early frames: types, the
`initialState` and `reducer` exports, constants and the helpers the view calls,
`View`, the shared components, then each section in reading order. A missing
component tag draws a placeholder, but a call to a missing function fails the
frame, so helpers come before their callers. The prompt asks the model to write
in this order and to split a large view into named section components.
For `edit_story` and `edit_element`, the preview appears after the proposal
passes validation and needs review.

Classes are checked for the state being rendered. A class used only after a
filter change is checked when that state renders. An invalid class rejects the
state change with the same `INVALID_CLASS` diagnostic and keeps the previous
story and styles. Use named variants and self-contained arbitrary values. Use
`gap` on a flex or grid parent to space its children.

The toolbar shows fuel use, render time, and peak memory in engine units, read
from the same evaluation that produced the preview. Budget errors include the
last accepted view's usage and limits so the editor can retry with smaller
inputs or intermediate results.

## Guest charts

The host ships bar, line and scatter charts. Any other chart is guest code
drawn with SVG tags, like the seed's sparkline. The catalog admits `svg`, `g`,
`path`, `circle`, `ellipse`, `rect`, `line`, `polyline`, `polygon`, `text`,
`tspan`, `title` and `desc`. Everything but `svg` must sit inside an `svg`.
`tspan` must sit inside `text`, and `svg` and `g` accept only SVG children.

Every SVG prop has a typed schema. Geometry is a finite number in viewBox
units. `d`, `points`, `transform`, `viewBox` and `strokeDasharray` accept only
numbers and their own commands, with a length cap. Line caps, joins, text
anchors, baselines, font weights and aspect ratios are enums. `fill` and
`stroke` accept `none`, `currentColor`, `transparent`, hex, or numeric `rgb()`,
`hsl()` and `oklch()`. Tailwind `fill-*` and `stroke-*` classes pass the same
class checks as other utilities.

The catalog admits no tag or prop that fetches, navigates, runs script, embeds
a document or names an element. There is no `id`, `href`, `xlinkHref`, `style`
or event handler, and no `use`, `image`, `a`, `foreignObject`, `script`, `style`,
animation, filter, gradient or clip path. Gradients and clip paths need an
`id` and a `url(#id)` reference, and two instances of one guest component would
repeat the same `id` in the page.

## Inspect

Select **Inspect** to open the source in the Studio sidebar. Hover an element to
highlight the line of TSX that created it. Click to select its outermost call.
Click the same element again to move one level deeper. The source follows the
selected level across files. The provenance buttons also select a level directly.
Double-click literal text to edit it in the preview and open its definition.
Report controls are inactive while Inspect is on. The host reads positions
with `view.sourceOf`.

A clicked element also appears as a chip above the chat input, with its line
number and the declaration that contains it, such as `Line 572 in
DistrictLookup`. The next message includes the element's editing capabilities
and numbered JSX. When there is both a usage and a definition, it includes
both so the assistant can target one instance or the shared component.
Remove the chip to send a message without this context. Sending clears it.

## Share a report

Select **Share** to open or copy a gzip link for [ts0.app](https://ts0.app/).
The link contains the accepted TSX, including its components, and the current
interaction state. The viewer runs the report with the same sample datasets
and catalog. Anyone with the link can read its contents. Viewer interactions
are local to that open page and reload restores the shared snapshot.

## Build and verification

```sh
pnpm --filter @ts0/example-story generate:data
pnpm --filter @ts0/example-story test
pnpm --filter @ts0/example-story build
pnpm --filter @ts0/example-story preview
node examples/story/scripts/browser-smoke.mjs
pnpm --filter @ts0/example-story eval:author --tools script
```

The standalone Vite build serves the story and source view with chat disabled.
The public `pnpm build:site` assembly serves this build at `/story/`. Chat
requires the local Vite development server. The browser smoke is also included in
`pnpm test:browser`. It runs without a key and writes light and dark screenshots
at desktop and phone widths for Chromium, Firefox, and WebKit into
`examples/story/output/`.

The author eval calls the OpenAI API. `--tools direct`, the default, offers the
direct story tools. `--tools script` adds `run_view_script` without a preview,
because Node has no DOM. The report records the choice.

`--session view-edits` sends six edit requests in sequence to one story and
grades each turn and the final story. It writes `session.json`, and each turn's
story files and diff, to the output directory. `--regrade <dir>` grades a saved
session again without model calls. `node examples/story/scripts/eval-browser.mjs
--env-file <path>` runs the same session in Chromium against the development chat
server, where `run_view_script` has the live preview. The development server adds
each step's token usage to the stream's message metadata for this driver.
`node examples/story/scripts/eval-audit.mjs <dir>` loads every saved turn into
Story Studio and audits its layout at 375 and 1280 pixels wide through the app's
preview, with no model calls.

[ts0 API feedback](./API_FEEDBACK.md)
