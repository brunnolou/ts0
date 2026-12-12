# ts0 and Vercel Run

Both runtimes summarize six orders for one customer. The guest calls
`listOrders(customerId)`, skips closed orders, calls `getQuote(id)` for the
three open orders, and adds their integer cent amounts. The approval variant
suspends after the four reads and resumes with a decision. Both runtimes must
produce the same summary and replay the recorded reads without reissuing them.

## Reproduce

Use Node 24 and pnpm 10.34.5 from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm --filter @ts0-spike/vercel-run spike
```

The spike uses the built `@ts0/core` entries and the published `run` package.
It overwrites [results.json](results.json) with measured values and probe
outcomes. The baseline uses macOS 27.2.1, an Apple M4 Pro, Node 24.18.0, ts0
0.3.0-beta.3, Run 2.1.14, and esbuild 0.28.2.

## Method

- **Package size.** Sum regular file lengths in the unpacked ts0 publish
  tarball and installed Run package. Both ship with zero mandatory JavaScript
  dependencies. Run embeds QuickJS and WASM in its distributed worker bundle.
  Node 24 supplies native type stripping, so the count excludes Run's optional
  TypeScript peer. The browser check bundles with esbuild in minified ES2022 ESM
  format and compresses the successful bundle at gzip level 9.
- **Cold start.** After two warmups, spawn a fresh Node process for each of 24
  samples per runtime. Time from before spawn through the first stdout byte of
  the checked summary. The timer includes process startup, imports and the whole
  first invocation. Run starts a worker and initializes QuickJS in that worker.
  The OS file cache may already be warm.
- **Warm latency.** After 32 warmups, take 240 samples per path. Run reuses
  workers and creates a fresh QuickJS context each invocation. Compare it with a
  reusable async ts0 program and with compiling the same source before every
  ts0 async call. The synchronous comparison uses the same in-memory host
  handlers through ts0 `compile()` imports and Run `syncHostFunctions`.
- **Host round trip.** Take 60 samples after 12 warmups. Measure with the Node
  clock between two host marker calls around 128 sequential `getQuote` calls.
  Divide by 128. Each sample includes guest loop cost and the combined return
  and entry costs of the markers. Startup is outside the marker window.
- **Throughput.** Take 20 batches of 64 summaries after four warmup batches at
  each concurrency. Each of the one or eight callers keeps at most one run in
  flight. Both use the warm async invocation paths. Run can use multiple
  workers. With ts0, the eight callers share the same Node thread.
- **Approval.** Take 60 pause/resume pairs after 12 warmups. Time to suspend
  includes creating the ts0 manifest and serializing its compact journal, or
  producing the signed Run continuation. ts0 compilation happens before the
  timer. Time to resume includes the replay and approval resolution. Checkpoint
  size is UTF-8 bytes at suspension and excludes the separate approval inbox.
  The ts0 append is an in-memory position check and write. Run uses its
  self-contained signed codec with one runner key for the spike.
- **Limits.** `while (true)` reaches ts0's default fuel limit and Run's guest
  execution timeout. The timer starts before compilation or invocation. The
  spike takes 24 samples after four warmups. A separate finite `for…of`
  workload also reaches ts0's fuel limit. Payload probes send ASCII strings
  with the shipped defaults.
  Run defaults to 256 KiB for source, 1 MiB for serialized host arguments and
  results, and 4 MiB for serialized host replies. The corresponding ts0
  memory budget uses engine units, so the probe outcomes are workload-specific.

Timings and rates report the median and the nearest-rank p95. Sampling rotates
the subject order and runs one workload at a time. Timings vary with machine
load and do not include live service calls, real approval waits, or persistent
storage. The browser bundle probe checks imports. Run requires Node worker
threads, which rules out browsers and edge runtimes that expose only Web APIs.
The workload is an in-memory agent tool with a small payload.
Run accepts more JavaScript syntax and serialized value types. It runs guest
code on a separate worker with a QuickJS heap. ts0 runs in-process and relies on
its compiler, runtime, and boundary for isolation.

## Sources

- [Run 2.1.14 package manifest](https://unpkg.com/run@2.1.14/package.json),
  [shipped documentation](https://unpkg.com/run@2.1.14/README.md), and
  [worker pool implementation](https://unpkg.com/run@2.1.14/dist/runtime/manager.js).
  The installed release declares Node >=20.19 and Bun support in its shipped
  README. The launch post documents the earlier Node >=22.13 requirement.
- [Run introduction](https://www.run-sdk.dev/docs/introduction),
  [API reference](https://www.run-sdk.dev/docs/reference), and
  [Vercel launch post](https://vercel.com/blog/introducing-run).
- [ts0 Core APIs](../../packages/core/README.md),
  [durable task pilot](../../docs/durable-task-pilot.md), and
  [limitations](../../docs/limitations.md).
