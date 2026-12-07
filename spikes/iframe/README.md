# ts0 and sandboxed React iframes

The same React host renders a quarterly review card in two ways. Both cards
use the same presentational components and CSS and show a title, a value, 20
rows, and an Approve button that delivers `{ type: "approve", payload: { id } }`.
The ts0 host compiles [the TSX view](view.tsx) on first use and reuses the
compiled program for identical widgets. Its catalog validates the view and
command. The iframe host receives the same TSX string and transforms it once
with Sucrase. Transforming in the host keeps Sucrase out of each frame. Each
sandboxed `srcdoc` document has its own React root and stylesheet.

The frame transfers a message port to the exact host origin. The host checks
the initial message's source and opaque origin and limits height and command
payloads to the fixture's protocol. Data, theme, resize, approval, and focus
messages use that port. The first render message carries the transformed
JavaScript. The bootstrap binds the React components and imports the view
through a blob URL. Its CSP starts with `default-src 'none'` and allows
`script-src <asset-origin> blob:` and `style-src <asset-origin>`. A `srcdoc`
also inherits the enclosing document’s CSP, so both policies must permit
the bootstrap and blob module. The frame uses `ResizeObserver` to fit the
host layout.

## Reproduce

Use Node 24 and the repository's pinned pnpm version. Run from the repository
root.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm build
pnpm --filter @ts0-spike/iframe spike
```

The command rewrites [results.json](results.json) with exact versions and
machine information. The recorded run uses an Apple M4 Pro, macOS 27.2.1, and
headless Chromium. The spike resolves both ts0 packages from their built
`dist` entries.

## What is measured

- **Payload.** Production esbuild with minified browser ESM, ES2022, and gzip
  level 9 per asset. The first widget includes the incremental runtime and
  widget. The iframe also includes its Sucrase host bundle and separate CSS. Both
  sides exclude the shared host React runtime, components, and CSS. The
  widget source metric isolates the identical TSX sent to either host. At 50
  widgets, the loopback server tallies actual CSS and
  module requests from the opaque frames. Transfer estimates weight these
  counts by the asset sizes at each compression setting. The script
  constructs `srcdoc` locally and reports its byte count separately. The
  transformed JavaScript travels over the message port, so it adds local
  messaging costs rather than network bytes.
- **First paint.** Time from starting insertion to Chromium's Element Timing
  timestamp for the last row, with the full card checked against the
  fixture. The common React host is up before the clock starts. The interval
  includes first-use ts0 compilation or Sucrase transformation, iframe
  navigation, local asset requests, messaging, and blob module loading.
  Each trial starts in a fresh browser
  context. The script alternates implementation order, discards four warm-up
  trials, and collects 36 samples per implementation.
- **Scaling.** Insert 1, 10, or 50 cards together. Stop after all host cards
  commit or all iframe heights are applied, followed by two
  `requestAnimationFrame` callbacks. This gives on-screen cards a paint
  opportunity. Each scale uses 36 timed trials and 10 separate memory trials
  per implementation.
- **Memory.** Sum Chromium CDP's `JSHeapUsedSize` after garbage collection
  for distinct V8 isolates hosting the page and its frames. Frames in the
  same isolate share a heap. CDP separately counts browser-wide renderer
  processes with one benchmark page open. The count can include spare
  processes. Browser-native DOM and compositor memory fall outside the heap
  count.
- **Updates and events.** Alternate a one-line and a two-line value to exercise
  resize synchronization and verify the resulting text. Time the update to a
  paint opportunity after the new host height. For commands, use Chromium
  tracing to compare click capture and validated host delivery on one clock,
  even across renderer processes. Verify all payloads. Each interaction uses
  four warm-up iterations and 36 samples per implementation.
- **Glue.** Count nonblank lines other than full-line comments in
  `ts0-host.tsx` and `ts0-browser.mjs`, or in `frame-host.mjs`,
  `frame-runtime.mjs`, and `frame-browser.mjs`. These files wire up the
  catalog or frame protocol, updates, theme, height, and focus. The shared
  React host, styling, widget source, and instrumentation are outside this count.
- **Probes.** Verify SSR with React's `renderToString`, match computed light and
  dark colors, exercise forward and backward Tab order, open and close a host
  dialog and restore focus, search for a below-the-fold row with Chromium's
  native Find in Page, and inspect CDP accessibility trees for both documents.

Timings use the median and nearest-rank p95. Heap, process counts and scaled
asset payloads use integer medians. The loopback timings
describe this small interactive card on one desktop browser. Network latency,
phone hardware, other browsers, arbitrary React apps, and renderer RSS fall
outside the measurements. The frame wins when the guest needs full JavaScript
or a separate browser-enforced document and origin. Process placement varies
with Chromium's site isolation policy. The frame can bundle its own libraries
and styles. A host-rendered ts0 view can use only its catalog and the supported
TypeScript subset. A frame can carry server-generated HTML in its own
document. The fixture's frame renders from client data in a separate document.

## References

- [HTML iframe sandbox](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe)
- [Sucrase TSX transform](https://github.com/alangpierce/sucrase)
- [CSP inherited by srcdoc and blob documents](https://www.w3.org/TR/CSP/#csp-inheriting)
- [Window.postMessage](https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage)
- [MessageChannel](https://developer.mozilla.org/en-US/docs/Web/API/MessageChannel)
- [ResizeObserver](https://developer.mozilla.org/en-US/docs/Web/API/ResizeObserver)
- [Chromium site isolation](https://www.chromium.org/Home/chromium-security/site-isolation/)
- [React createRoot](https://react.dev/reference/react-dom/client/createRoot)
- [React renderToString](https://react.dev/reference/react-dom/server/renderToString)
- [PerformanceElementTiming](https://developer.mozilla.org/en-US/docs/Web/API/PerformanceElementTiming)
- [CDP Performance](https://chromedevtools.github.io/devtools-protocol/tot/Performance/)
- [CDP Runtime](https://chromedevtools.github.io/devtools-protocol/tot/Runtime/)
- [CDP SystemInfo](https://chromedevtools.github.io/devtools-protocol/tot/SystemInfo/)
- [CDP Tracing](https://chromedevtools.github.io/devtools-protocol/tot/Tracing/)
- [CDP FindInPage](https://chromedevtools.github.io/devtools-protocol/tot/FindInPage/)
- [CDP Accessibility](https://chromedevtools.github.io/devtools-protocol/tot/Accessibility/)
- [ts0 boundary review](../../docs/boundary-review.md)
- [ts0 limitations](../../docs/limitations.md)
