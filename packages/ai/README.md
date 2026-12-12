# `@ts0/ai`

Ready-to-use [Vercel AI SDK](https://ai-sdk.dev/) tools for `@ts0/core` and `@ts0/react`.

`@ts0/core` and `@ts0/react` stay free of AI SDK dependencies. `@ts0/ai` wraps their boundary, catalog, and source-editing primitives into tools shaped like the ones coding agents already use well.

## Install

```sh
pnpm add @ts0/core @ts0/ai ai zod
```

Add `@ts0/react` if you use `@ts0/ai/react`, `@ts0/ai/view-script` or `@ts0/ai/preview`. The preview also needs `react-dom`.

## Entry points

| Entry                 | Exports                                                                                                                     | Use when                                                                                                                             |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `@ts0/ai`             | `createTs0Tools`                                                                                                            | Let an agent compile and run bounded synchronous TypeScript with host-granted imports (`run_ts`).                                    |
| `@ts0/ai/async`       | `createTs0AsyncTools`                                                                                                       | Let an agent await host-registered async effects with `abortSignal` forwarding (`run_ts_async`).                                     |
| `@ts0/ai/react`       | `createTs0ViewTools`, `formatSelectionContext`                                                                              | Let an agent inspect and edit a catalog-backed TSX view (`read_view`, `edit_element`, `edit_view`, `write_view`, `list_components`). |
| `@ts0/ai/view-script` | `createTs0ViewAuthoringTools`, `createTs0ViewScriptTools`, `viewScriptSchema`, `viewScriptToModelOutput`, `auditViewLayout` | Let an agent run one bounded script that edits with logic, checks the draft in a preview and commits once (`run_view_script`).       |
| `@ts0/ai/preview`     | `createDomPreviewAdapter`, `createSnapdomCapture`                                                                           | Mount a draft in the browser so a script can audit its layout, interact with it and capture screenshots.                             |

## Run TypeScript (`@ts0/ai`)

`createTs0Tools({ imports, limits })` returns `{ tools: { run_ts }, instructions }`.

- The host fixes `imports` and `limits` once; the model never chooses grants.
- Every call compiles, runs, and returns bounded JSON + budget metrics, or a structured diagnostic (`code`, `message`, `line`, `column`) so the model can repair and retry.
- `instructions` bundles the concise `ts0` subset reference so you do not have to hand-maintain guest syntax prompts.

Pass `exportName` to select a named export when the guest has more than one. Omit it for a guest with one named export. The async entry accepts one guest source and forwards the AI SDK's abort signal to host effects.

## Edit live React views (`@ts0/ai/react`)

`createTs0ViewTools({ catalog, data, limits, document? })` returns `{ tools, execute, instructions }`:

| Tool              | Purpose                                                                                                                                                                                                                                              |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `read_view`       | `{}` returns the declaration outline and render budget. Pass `declaration`, `offset`/`limit`, or `module` for numbered source (`line\| code`), or `full: true` before `write_view`.                                                                  |
| `edit_element`    | Direct `@ts0/core/source` JSX edits (`set_prop`, `remove_prop`, `set_text`, `rename`, `replace`, `remove`) addressed by `line`, optional `column`, optional `module`, and required `expected_tag`. Returns `lineDelta` and updated line bounds.      |
| `edit_view`       | Exact string replacements (`edits: [{ old_string, new_string, replace_all? }]`, 1 to 20, optional `module`) with line-ending preservation. Edits apply in order and save together or not at all; a failed match names its index, such as `edits[2]`. |
| `write_view`      | Full entry-file replacement after `read_view({ full: true })`. Feed streamed `source` deltas into `streamTsxView()` for live preview frames.                                                                                                         |
| `list_components` | Catalog-generated component, prop, nesting, and action reference. Pass a case-sensitive `prefix` to list only the components whose names start with it.                                                                                              |

### Server vs. browser execution

- **Server-owned document:** pass `document: { read(), commit(expectedRevision, next) }` so each tool ships with `execute` attached. Return `{ revision, source, modules? }` from `read()`. In `commit()`, atomically compare the revision, save `next` (`{ source, modules? }`), and advance the revision. Return `true` once saved or `false` for a stale revision, which fails the tool with `STALE_VIEW` so the model re-reads and retries. Return `{ code, message }` to refuse the change for any other reason, such as a user declining it: the tool fails with that code and message and no retry hint, so the message carries the host's guidance. `commit()` may return a promise.
- **Layout audit:** pass `preview` (a `PreviewAdapter`, see `@ts0/ai/preview`) and `viewports` to return `layout` from every saved `edit_element`, `edit_view` and `write_view`: one `{ viewport, issues, truncated? }` entry per viewport, or `{ viewport, error }` when that audit could not run. The write stays saved whatever the audit finds. `viewports` defaults to one 1280×800 viewport, and each viewport reports at most 20 issues. Without `preview`, a write costs what it did. Pass `hasPreview: true` to describe the audit in `instructions` when the browser holds the adapter, and pass the adapter to `execute(name, input, document, preview)`.
- **Browser-owned document:** omit `document` on the server to pass schema-only `tools` to `streamText()`, and execute tool calls in the browser with `execute(name, input, document)` + `addToolOutput()`. Keep the tool factory and document adapter stable across calls within the session. Story Studio shares the schemas and source primitives with its own browser executor for history and review.

### Selection context without full-file reads

When a user clicks an element in an inspector, pass the `view.sourceOf()` target (and enclosing call site when `jsxCallSites: true`) as `target: { position: span }` alongside the source and any modules in `formatSelectionContext()`. The returned `context` includes the clicked element, its enclosing usage, literal/dynamic prop capabilities, and bounded line-numbered JSX snippets so the model calls `edit_element` directly with zero `read_view` calls.

## Script view edits (`@ts0/ai/view-script`)

`createTs0ViewAuthoringTools({ catalog, document?, preview?, viewports?, compileView? })` returns the direct view tools plus `run_view_script`, with one `execute` and one `instructions` string. `createTs0ViewScriptTools` returns `run_view_script` alone.

`run_view_script` runs a `compileAsync` guest over an in-memory draft of the view:

- `"ts0:view"` effects read, search, list components and elements, edit by stable `elementId`, checkpoint, `restore(checkpoint)` with the result of `checkpoint()`, run diagnostics and `commit()`. `listComponents({ prefix })` lists only the components whose names start with the case-sensitive prefix, like `list_components`. `editView` takes the same input as `edit_view` and changes the draft only when every edit applies. Every effect returns `{ ok, ... }` data and never throws into the guest.
- `commit()` checks the draft and stages it. The host calls `document.commit()` once, only after the script returns successfully, before its deadline and without an abort. The result's `committed` field says whether the view changed. A refusal from `document.commit()` becomes the result's error.
- With a `preview`, a committed script returns `layout`, the published view's audit at the host's `viewports`, in the same shape as a direct write. A script then needs no `mount()` or `auditLayout()` unless it tests interaction or state.
- `"ts0:preview"` effects exist only when the host passes a `preview` adapter: `mount`, `auditLayout`, `interact`, `query` and `capture`. Each one mounts the current draft first when it changed.
- Captures stay outside the VM. `toModelOutput` admits each one after checking its image header and size, and sends it to the model as an image part beside the JSON result. A capture without `dpr` or `quality` gets the script's remaining capture bytes as its budget.
- `snippets` carries multi-line JSX out of band. The host calls the task as `run(snippets)`, so the guest reads `snippets.name` as a plain string instead of escaping template literals. Without snippets, `run` receives an empty record. The tool takes no `args`.

Pass `compileView(files)` to check drafts with the host's own compiler. It returns `{ view, components?, styles? }`, and the direct tools use it too. `styles(tree)` takes the tree that `view.render()` returns and gives its CSS, or `{ code, message }` to refuse it, either directly or as a promise. `diagnostics()` and `commit()` report a refusal of the draft's initial render, a direct write fails with it before `document.commit()`, and the preview applies `styles` after every render.

The entry also exports the document types a host implements: `ViewDocument`, `ViewSnapshot`, `ViewCommitResult` and `ViewRefusal`.

For a browser-owned document, pass schema-only `tools` to `streamText()` on the server, run `execute("run_view_script", input, document, preview)` in the browser and send the output back with `addToolOutput()`. The server's `toModelOutput` treats that output as untrusted and admits only known fields and valid images.

`auditViewLayout(preview, { view, data?, components?, styles?, viewports?, signal? })` is the audit the tools run after a saved write. A host with its own write tools calls it after a save to return the same `layout`.

A server that cannot load the catalog, or runs TypeScript in plain Node without a bundler, can use `viewScriptSchema({ module, toolName?, hasPreview?, viewports?, maxResultBytes?, maxCaptures?, maxCaptureBytes? })` instead. It returns `{ tools, instructions }`: the same schema-only `run_view_script` that `createTs0ViewScriptTools` builds from it, and the script instructions. Pass `catalog.module` as `module`. `viewports` names the sizes a committed script is audited at; it defaults to one 1280×800 viewport, and the script tools take the same option. `toModelOutput` admits `layout` only on a committed result, and counts it toward `maxResultBytes`. Its source, `src/view-script-schema.ts`, imports only `zod` at run time and no relative module, like `src/view-tool-schemas.ts`.

## Browser preview (`@ts0/ai/preview`)

`createDomPreviewAdapter({ components, capture?, setupDocument?, wrap?, minFontSize?, container? })` renders each session in an off-screen same-origin `<iframe>` sized to the requested viewport. Guest DOM, styles and focus stay out of the host document. `setupDocument(doc)` adds the host's CSS and fonts to the frame.

`wrap(view, doc)` returns the element the frame renders around each view, such as the host's context providers, or a CSS-in-JS cache pointed at `doc.head`. The view renders in the frame's own document, so it inherits nothing from the host app's ancestor elements: recreate an inherited font, colour or direction in `setupDocument`.

- `auditLayout()` reports horizontal overflow past either side of the preview, clipped content, text and boxes that spill into a padding, zero-size controls and text, overlapping controls, and visible text outside `<svg>` whose computed font size is below `minFontSize` px (`small-text`). `minFontSize` defaults to 11. Text or a box spills when it reaches more than 2px into the padding of its nearest ancestor with padding on that side, unless it is out of flow, has a negative margin on that side, or something on the way, that ancestor included, clips or scrolls it. Each issue carries its element's text, whitespace collapsed, up to 80 characters, so an issue can be matched to content without a capture. An element that generates no box, such as an SVG `<title>` or the `<option>` of a closed `<select>`, is never zero-size. An sr-only element, clipped to nothing on purpose, is never zero-size or clipped. A box with `text-overflow: ellipsis` cuts its text on purpose, so nothing it holds is clipped horizontally. A padding is measured at the scale its box is drawn, so a transformed box spills only as its drawn edges show. Each issue maps back to its source `line`, `column`, `expectedTag` and call site through `nodeAttributes` and `view.sourceOf()`.
- `interact()` clicks, types, scrolls, presses keys or dispatches a reducer action, then waits for the preview to settle.
- A session's first `mount()` renders once the stylesheets that `setupDocument` links have loaded or failed, for at most 2.5 s, so components first measure a styled layout.
- `mount()` and `interact()` return once the latest render's styles apply and the preview settles: it goes 100 ms without a DOM mutation, a running animation of its document that ends, or a loading web font, and fonts count for at most 150 ms. 100 ms outlasts the pause before a JS chart animation's first frame. A render during the wait, such as an asynchronous action, starts the wait again. A view that keeps changing is left as it is after 2.5 s, which covers a JS chart animation such as Recharts' default 1.5 s. An animation that repeats forever, such as a spinner, is not waited for.
- Turn animations off in preview components, for example with Recharts' `isAnimationActive={false}` or a `setupDocument` stylesheet that sets `animation: none` and `transition: none`. Each mount and interaction then settles in about 100 ms, and captures show the final state.
- `mount({ styles })` runs the hook after every render, including each reducer action, and applies only the latest render's CSS. A render reaches the DOM only once its CSS applies, so components such as Recharts' `ResponsiveContainer` first measure the styled layout. The CSS goes into one constructed stylesheet that the frame document adopts, so a Content Security Policy without `'unsafe-inline'` in `style-src` still applies it. The stylesheet ignores `@import` rules. A refusal clears the CSS and appears in the mount or interaction's `errors`. A hook that throws or returns another value reports `STYLES_FAILED` with a fixed message.
- `capture()` shows the whole view. It lays the preview out at its full content height and the viewport width while it captures, then restores the preview's size and scroll position. `capture({ target })` shows one element's box, where `target` is an `instanceId` from `query()` or a selector, as in `interact()`. `maxCapturePixels` and a limit of 8192 pixels a side apply to the box that is captured, the most a view script admits. Without a `dpr`, a capture over either is taken at the largest dpr up to 1, in hundredths, that fits; with one, it fails with `CAPTURE_TOO_LARGE`. Without a `dpr` or `quality`, a capture over its `maxBytes` budget is taken again at quality 0.6 and 0.4, then at lower dprs down to 0.5, and fails with `CAPTURE_TOO_LARGE` if it still does not fit. The result's `dpr` says which was used. Each capture is flattened onto the nearest opaque background colour of the captured element or its ancestors, or white, passed to the capture function as `background`. The adapter hands that element to the injected capture function. `createSnapdomCapture(snapdom)` adapts [SnapDOM](https://github.com/zumerlab/snapdom) without adding it as a dependency.

The entry reads no browser globals at import time, so a server can import it to share types.

## Non-goals

- No shell, virtual filesystem, or persistent REPL.
- No standalone DOM or CSS patch tools (`@ts0/dom` and `@ts0/style` stay behind host turns and catalog validation).
- No bundled scheduler for durable tasks — keep `start_task` / `task_status` host-owned so your app controls persistence, fencing, and authorization.
