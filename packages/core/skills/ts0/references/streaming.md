# Stream model-written TSX

Render a view while the model is still writing it. Read [render-views.md](render-views.md) first: streaming uses the same catalog, components and errors. The streaming section of `node_modules/@ts0/react/README.md` has the full contract.

## Pick the API

| The model writes…                                                                                | Use                                        |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------ |
| One program that owns the layout, with shared components, and maybe a reducer                    | `streamTsxView`                            |
| One small, independent widget per slot of a layout the host fixes, like a dashboard's named grid | `streamTsxSections` or `<SectionStream />` |

Sections are stateless, fenced per slot, and each slot can be revised or retried on its own. Each section compiles in full once its closing fence arrives, so it can call `extraImports` as it appears. A streamed view can share components across the page and keep state, but it is one program: one error fails the final view, and its previews never call the host.

## One streamed view

`streamTsxView(chunks, { catalog, data, pending, signal })` takes the raw source as text chunks, with no fences. It also accepts the `compileTsxView` options, such as `limits` and `extraImports`. It yields four kinds of event:

- `frame` carries a validated preview `tree`.
- `frame-error` carries the `error` of a preview that failed. The last `frame` stays current.
- `view` comes once at the end with the compiled `view` and its `tree`.
- `error` comes once at the end instead of `view`.

```tsx
for await (const event of streamTsxView(chunks, {
  catalog,
  data,
  pending: "Skeleton",
  signal,
})) {
  if (event.type === "frame") {
    setPreview(renderTree(event.tree, components))
  } else if (event.type === "view") {
    setView(event.view)
  } else if (event.type === "error") {
    setError(event.error)
  }
}
```

How frames work:

- **A frame is the completed top-level declarations.** Nothing inside an unfinished declaration renders. The stream measures the whole source every 64 characters, or half the last measured prefix (rounded up) when that is longer, so a frame can trail its declaration by that much. Frames depend only on the text, never on how it was chunked.
- **Previews never call the host.** A frame compiles with the catalog's inert element types only, never with `extraImports`. A frame that references a host import emits `frame-error`, and only the final compile can call the host. When previews matter, compute host results before the stream starts and pass them in `data` — or, for on-demand per-branch reads that do not block siblings, expose a catalog `Request` tag plus a shared guest `reads` module (`<Query query="…">{(data) => …}</Query>`), keeping fetches disabled during preview frames and enabling them when mounting the final `view` (see the `On-demand reads without blocking siblings` recipe in `node_modules/@ts0/react/README.md`).
- **A component that hasn't arrived renders `pending`.** In a frame, a capitalized tag that resolves to nothing, including the root of `<UI.Part />`, renders the catalog component named by `pending`, without its props or children. Without `pending`, that frame fails. `pending` must name a catalog component (`INVALID_PENDING` otherwise, before the producer starts), and catalog child rules apply to it, so allow it wherever guest components appear. A call to a plain function that hasn't arrived fails the frame.
- **A failed frame keeps the last one.** A frame that fails to compile, render or validate emits `frame-error`, including binding errors such as `DUPLICATE_BINDING`. When the syntax can never compile, such as after a bidirectional control character, the stream emits one `frame-error` and stops measuring.
- **Frames are previews. The last event decides.** At the end, the whole source compiles with the normal rules, so an unknown tag is an error again. The stream ends with one `view`, carrying the compiled view and its tree, or one `error`. Render frames for display only and mount the final `view` with `Ts0View` for interaction. On `error`, keep the last accepted view and send the error back to the model.
- **A stateful frame needs both state exports.** Until `initialState` and `reducer` have arrived, frames fail. After that they render with the initial state.
- `limits.maxSourceLength` bounds the buffered source (`SOURCE_LIMIT`). A producer failure ends with `STREAM_ERROR`, and aborting the signal ends the stream with no final event.

A host without React builds the same loop from `@ts0/core/source`: `declarationPrefixLength` finds the settled part of a source, and `compilePreview` compiles it with a fallback element type for tags that haven't arrived. `node_modules/@ts0/core/README.md` documents both.

## What the model must write

Early frames come only from source in the right order. Teach the model these rules:

1. **State exports first.** Write `export function initialState` and `export function reducer` before anything else.
2. **Then the view.** `View` lays out the page as named components, so the first frame shows the whole layout with a pending element in each place.
3. **Then the components, in page order.** Each fills in when its declaration closes.
4. **Helpers and constants before their callers.** A call to a function that hasn't arrived fails the frame, unlike a tag.
5. **Shared wrappers early.** A pending element drops its props and children, so a component whose `Card` or `Section` wrapper hasn't arrived shows only the pending element. Declare wrappers used in several places right after the view.
6. **Export at the declaration.** A single `export { … }` at the end gives no early frames: until it arrives, nothing is exported.
7. **Split large views into sub-components in the same file.** There are no imports between guest files.
8. **Read host results from data.** A preview fails while the view calls a host import. If the app grants imports to the final view, say which data fields already hold their results, so previews can render.

The copyable system-prompt block in [prompting.md](prompting.md#a-copyable-system-prompt) teaches these rules.

## Sections

Sections stream fenced blocks, one per slot of a layout the host declares:

````text
```tsx summary
export const View = data => <Text>Total {data.count}</Text>
```
````

- `streamTsxSections(chunks, { catalog, slots, data })` emits the layout first, then a `section` or `section-error` event per slot as each closing fence arrives. `<SectionStream stream={…} slots={…} catalog={…} components={…} placeholder={…} />` consumes the same chunks in React and keeps each slot's last accepted tree when a revision fails.
- Slot IDs match `[A-Za-z0-9][A-Za-z0-9_-]*`. Each section is limited to 65,536 UTF-8 bytes by default (`maxSectionBytes`). A repeated slot ID is a revision. At the end, each slot never seen emits `MISSING_SLOT`.
- Section views are stateless. A section that exports a reducer fails with `STATEFUL_SECTION`.
- `resolveDashboardSlots({ catalog, slots, generate })` runs one generator per slot in parallel and feeds a failed compile or render back to the next attempt, two attempts by default. Its `resolved` map can be passed as `initialSlots` for server rendering.

Tell the model the slot IDs, the fence format, and that each section is a complete, stateless program.

For in-place edits, `jsxElements` exposes typed attributes and `literalChildren`. Use `setLiteralProp` for a prop or `replaceLiteral` for a child, then admit the returned `source`.
