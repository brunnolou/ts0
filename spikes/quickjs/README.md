# ts0 and QuickJS-WASM

The spike measures the cost of loading both engines, preparing the same source,
and running a compiled rule on host data. It compares `@ts0/core` with
`quickjs-emscripten-core` plus `@jitl/quickjs-wasmfile-release-sync`, the smallest
production setup recommended by QuickJS Emscripten. It also measures the default
`quickjs-emscripten` package for setup and size. Both QuickJS setups run the
same release-sync WASM. [QuickJS Emscripten packaging guide](https://www.npmjs.com/package/quickjs-emscripten/v/0.32.0#reducing-package-size),
[release-sync variant](https://www.npmjs.com/package/@jitl/quickjs-wasmfile-release-sync/v/0.32.0).

## Reproduce

Run from the repository root with Node 24 and the repository's pinned pnpm.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm exec playwright install chromium
pnpm --filter @ts0-spike/quickjs spike
```

The script writes [results.json](results.json) only after the fixtures and probes
pass. It records the benchmark input fingerprint, versions, and environment.
Static export checks the fingerprint and package versions. See the results for
the committed run's machine and browser. esbuild and Playwright come from the
root lockfile.

## Measurements

- **Browser and install size.** Browser size counts minified ES2022 ESM and the
  separate WASM file, raw and gzip level 9 per asset. The TypeScript setup also
  counts the type-stripper ESM. Installed size sums logical package-file bytes and
  counts the production dependency graph once per setup. It excludes the
  type-stripper, dev dependencies, filesystem block padding, and pnpm store
  deduplication. The ts0 install count uses the workspace build's published files.
- **TypeScript preparation.** QuickJS takes JavaScript. We use Sucrase's
  TypeScript-only transform with ES transforms disabled. It is a browser-ready
  JavaScript bundle that handles TypeScript and provides an optional JSX
  transform. These rules only need type stripping. Syntax coverage, TSX
  transformation, and type checking are outside the timed workloads. The
  JavaScript baseline uses the same source stripped ahead of time. A host that
  already receives JavaScript or strips types elsewhere can omit the browser
  transform. [Sucrase transforms](https://github.com/alangpierce/sucrase#transforms).
- **Cold first result.** Every browser mode loads the fixed, pre-stripped
  pricing fixture module before the timer starts. The timer starts in the loader
  before dynamic imports and stops once a host-accessible result is available.
  The first call compiles and runs the pricing rule. QuickJS loads, compiles,
  and instantiates its WASM and creates a context. Each Chromium sample uses a
  fresh page and browser context with HTTP caching disabled. The loopback server
  serves raw bytes, so the timings include local requests and exclude internet
  or CDN latency. Each Node sample uses a fresh subprocess with the compile
  cache disabled. Starting Chromium or Node and operating-system disk cache
  misses are outside the benchmark protocol. Each setup discards five warm-up
  samples and records 35.
- **Warm preparation.** The three programs price an order, filter and rank
  records, and reduce a UI action into state. ts0 compiles the typed source.
  QuickJS evaluates the pre-stripped ES modules using `evalCode` in a running
  WASM module. We also time type stripping by itself and type stripping plus
  evaluation. The context starts empty per sample outside the timed interval.
  Each sample reports time per full three-program corpus, averaged over ten
  repeats after 20 discarded warm-ups. Each QuickJS module gets a distinct
  filename. [QuickJS context API](https://github.com/justjake/quickjs-emscripten/blob/main/doc/quickjs-emscripten-core/classes/QuickJSContext.md#evalcode).
- **Warm record calls.** An already prepared program filters, ranks, and
  aggregates 1,000 fresh-to-the-guest records. ts0 validates and converts the
  host data. QuickJS takes one serialized JSON argument, parses it inside the VM,
  and returns a structured result using `vm.dump()`. The spike also tests
  building arrays and objects via the documented handle API. It records both
  results. The measurement includes marshalling in both directions. It uses
  one complete call per sample after 20 discarded warm-ups. Hosts that keep data
  resident inside a VM have a different workload. [QuickJS context API](https://github.com/justjake/quickjs-emscripten/blob/main/doc/quickjs-emscripten-core/classes/QuickJSContext.md).
- **Loop throughput.** Both engines run 10,000 nested arithmetic iterations
  over the same arrays and return the same numeric checksum. We convert the
  mean duration of five compiled calls to iterations per second per sample
  after 20 discarded warm-ups. The 95th percentile of throughput is its
  high tail. This loop exhausts ts0's default fuel. The ts0 measurement raises
  the budget to the hard fuel ceiling so the full workload fits.
- **CSP.** The page loads its scripts externally under `script-src 'self'`.
  The spike checks that ts0 returns the pricing result and that Chromium rejects
  WASM initialization for both QuickJS setups. Both are rerun with
  `'wasm-unsafe-eval'` as a positive control. A `source` query value with a
  different price also checks that the runner uses the fixed fixture. The
  browser message appears in the result. [CSP Level 3 WASM compilation rules](https://w3c.github.io/webappsec-csp/#can-compile-wasm-bytes).
- **Stopping runaway work.** QuickJS runs `for (;;) {}` under an interrupt
  handler with a 10 ms deadline. ts0 meters a nested `for...of` over 1,000 values
  and returns a fuel error at 100,000 units. The spike times host-visible stops
  after five discarded warm-ups and records 35 samples for each. The two
  settings represent different policies. [QuickJS interrupt handler](https://github.com/justjake/quickjs-emscripten/blob/main/doc/quickjs-emscripten-core/classes/QuickJSRuntime.md#setinterrupthandler),
  [ts0 runtime limits](../../docs/limitations.md#runtime-and-boundary).

The warm measurements use the minimal QuickJS setup in Chromium. Each warm
preparation, record-call, and throughput metric records 100 samples. Median is
the center value or the mean of the two center values. P95 uses nearest rank.
Regular QuickJS runs use the default runtime settings. The stop probe configures
its interrupt handler explicitly. The measurements describe the latency and size
of these setups and workloads on one desktop.
