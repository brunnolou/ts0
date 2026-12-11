# ts0, Sval and JS-Interpreter

This spike measures the browser cost of running TypeScript input in three
in-process interpreters. It verifies the pricing rule, reducer, TSX element, and
top-20 total against expected outputs before collecting timings. The total scans
1,000 records, sorts the 100 eligible rows by price, and sums the first 20.

## Reproduce

Use Node 24, pnpm 10.34.5, and Playwright's Chromium.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm build
pnpm --filter @ts0-spike/js-interpreters spike
```

The command rewrites [results.json](results.json) with exact versions and fresh
measurements. The recorded run used an Apple M4 Pro, macOS 27.2.1, Node 24.18.0,
and headless Chromium 159.0.8154.6. Timings vary with browser, machine, and load.

## Packages and setup

- **@ts0/core 0.3.0-beta.0** uses the built synchronous entry. The TSX fixture
  enables `jsx: true` and returns an element descriptor. It exercises compilation
  and evaluation without involving a React renderer.
- **Sval 0.6.12** uses the published ESM entry, Acorn 8.19.0 from the workspace
  lockfile, and the default `sandBox: true`, `sourceType: "script"` settings.
  The host calls the guest function through `interpreter.exports`.
  [Sval documentation](https://github.com/Siubaak/sval#usage)
- **JS-Interpreter 6.0.2** uses the separately maintained npm distribution's
  pre-minified library entry, including its embedded Acorn fork. The project
  targets **ES5**. Its browser bundle leaves the optional Node `vm` dependency
  external. The package uses the browser worker path for regular expressions
  when available. The workload uses no regular expressions or workers.
  [npm distribution](https://www.npmjs.com/package/js-interpreter),
  [published source](https://cdn.jsdelivr.net/npm/js-interpreter@6.0.2/lib/js-interpreter.js),
  [upstream API](https://neil.fraser.name/software/JS-Interpreter/docs.html)
- **Sucrase 3.35.1** provides lightweight, in-browser type stripping and JSX
  lowering through one JavaScript API. The JSX transform calls a small guest
  factory that returns the same descriptor shape as ts0. ES transforms are
  disabled because the supplied fixtures fit ES5 after type and JSX lowering.
  General modern JavaScript input to JS-Interpreter would also need an ES5
  downlevel transform and may need polyfills.
  [Sucrase transforms and JSX options](https://github.com/alangpierce/sucrase#transforms)

## What is timed

- **Bundle weight.** esbuild 0.28.2 bundles browser ESM, targets ES2022, and
  minifies. The results include raw and gzip-9 bytes for each engine, Sucrase,
  and each combined TypeScript stack. They include parser bytes and exclude the
  benchmark harness and TSX factory.
- **Transpile and compile.** Sucrase timings cover the transform alone.
  End-to-end source preparation measures `compile` for ts0, Sucrase +
  `parse` for Sval, and Sucrase + `appendCode` for JS-Interpreter. The
  JS-Interpreter contexts already exist so this does not time initialization and
  built-in polyfills. Each append gets a fresh prepared context. Sval's parse
  yields an AST, while ts0 binds a callable program and JS-Interpreter registers
  declarations.
- **Warm calls.** The engines reuse the loaded guest. ts0 validates and
  converts the host array on each call. Sval receives the host array by reference,
  with a second series that includes `structuredClone` to avoid sharing that
  reference. JS-Interpreter uses `nativeToPseudo` for the argument and executes
  a fixed invocation through `appendCode` and `run` on each call. It converts
  the result with `pseudoToNative`. This is a measurement of the public
  integrations, including their different boundary costs.
- **Sort.** ts0 uses `toSorted`. Sval and JS-Interpreter sort the newly filtered
  array with `sort`. JS-Interpreter implements `sort` as a guest bubble-sort
  polyfill. The timings depend on how many rows pass the filter and how the
  engine implements its array methods.

All timing entries have 10 warmup samples and 50 measured samples. Compile and
transpile samples average 20 operations. Latency uses one call per sample and
throughput uses five. The throughput p95 describes the high end of observed
call rates. These figures do not estimate cold-page latency or React rendering.
The results list the standalone Sucrase timings alongside the probes because
ts0 has no separate transpile step. The TypeScript bundle chart groups the
core with the two interpreter and transpiler combinations.

## Boundary observations

The probes check direct source acceptance, guest-visible names, mutation of a
plain record, execution and memory controls on small finite programs, and
availability of clock and random functions. A global name's type does not
identify the object behind it. The probes compare Sval's default configuration
with explicit `sandBox: true`, the same sandbox setting as the default. Cloning
input is a host integration choice.

The comparison page's Node example for Sval runs the bundled `pricing.ts.txt`
fixture as trusted code. Use the bounded ts0 host example for store-authored
rules.

The resource probes run each interpreter and configuration in a dedicated Web
Worker. Each worker warms up 10 times and retains 50 elapsed times. The worker
times preparation and execution together. The test loop has 100 iterations.
ts0 runs its supported `for...of` equivalent with a 30-unit fuel limit.
JS-Interpreter uses its default settings, and the host stops after 10 calls
to `step()`. The allocation joins two 32-character strings. ts0 is given a
40-unit memory budget to exercise its limit with a small allocation.

The page can terminate each worker at its 1,000 ms deadline. A separate idle
worker verifies that path. Its one elapsed observation includes worker setup
and the host timer delay. The resource samples describe the small programs
above.

## Isolation probes

`isolation.mjs` checks whether guest code changes anything the host can
observe. Each probe runs a guest program, then looks in the host realm for a
marker: an own property on the host global, or an inherited property on a
fresh host `{}` or `[]`. The host removes the marker after each probe.

- Write a property on the global object (`globalThis`, `window`, `self`,
  `this`).
- Reach the `Function` constructor through `({}).constructor` and through
  `[].map.constructor`, then run `this.<marker> = 1` with it.
- Pollute `Object.prototype` and `Array.prototype`, directly and through
  `__proto__`.

`isolation-worker.mjs` runs two unbounded programs in a dedicated Web Worker
per engine, with a 1,000 ms host deadline: `while (true) {}` (unbounded
recursion for ts0, which has no `while`) and doubling a string to 64 MiB.
JS-Interpreter runs once with `run()` and once with a host cap of 1,000,000
`step()` calls. Sval runs with its defaults and with explicit `sandBox: true`.
ts0 runs with its default limits.

These probes check specific versions with specific programs. They show what
each engine stops by default, not that any engine is free of escapes.
See ts0's [boundary review](../../docs/boundary-review.md),
[security review](../../docs/security-review.md), and
[language and resource limits](../../docs/limitations.md).
