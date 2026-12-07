# Comparison spikes

Each alternative lives in `spikes/<slug>/` as a private `@ts0-spike/<slug>` workspace package. Use Node 24, `.mjs` scripts, exact competitor dependency versions and `workspace:*` for ts0 packages. Keep the workspace install policies. Expose a single `spike` script so recursive build, type-check and test commands skip the measurement. Run `pnpm build`, then `pnpm --filter @ts0-spike/<slug> spike`. Measure the built ts0 `dist` files. Workspace package exports point at source, so resolve both the entry and any nested ts0 imports to `dist` explicitly.

- [LLM first-try validity](llm-eval/README.md) grades model-written ts0 logic and TSX on 14 tasks, with offline verification and optional live diagnostic repair.

## Measurement rules

- Use equivalent workloads on the same machine and in the same run. Assert equivalent output when possible. Use the alternative’s smallest documented production setup that supports the workload.
- Warm up before measuring latency or throughput. Record the median and p95 from the same sample set, the sample count, and what the timer includes. Use Playwright Chromium for browser measurements, with other engines when their behavior matters.
- Use esbuild with minification, browser ESM and an ES2022 target. Apply gzip at level 9 and record both raw and gzip bytes. Include any required WASM binary in both totals.
- Document versions, the reproduction command, assumptions and caveats in each spike README. Explain performance or simplicity advantages for either side. Use label wording that spells out what each value measures.
- Plot bar comparisons from zero. A log scale is optional for comparisons spanning more than 10× and must be labeled. Show metrics favoring the alternative even if they are outside the charts.

## Results file

Commit a `results.json` in the spike directory. The site validates the file at build time.

| Field          | Meaning                                                                                                                                                                                             |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `slug`         | Spike directory and comparison route segment.                                                                                                                                                       |
| `measuredAt`   | ISO calendar date, `YYYY-MM-DD`.                                                                                                                                                                    |
| `environment`  | Nonempty strings for `os`, `cpu`, `node`, and `browser` when used.                                                                                                                                  |
| `versions`     | Package or tool name to version string.                                                                                                                                                             |
| `inputsSha256` | Optional SHA-256 fingerprint of the spike inputs.                                                                                                                                                   |
| `metrics`      | Rows with unique kebab-case `id`, a `label`, `unit`, `better` (`lower` or `higher`), a short `method`, and `values`.                                                                                |
| `values`       | At least one entry per side. Each has a `subject` (`ts0` or `alternative`), a unique `label` per side, and a nonnegative `value`. Sampled entries also have a `p95` and positive integer `samples`. |
| `probes`       | Optional qualitative outcomes with unique kebab-case `id`, a `label`, and nonempty `ts0` and `alternative` strings.                                                                                 |

Units are `bytes`, `ms`, `us`, `per-second`, `count` and `lines`. Latency and rate units (`ms`, `us` and `per-second`) require sample statistics and accept fractional values. Bytes, counts and lines use integers and can also report paired sample statistics. Use probes when a tool cannot complete a workload. Record the results in JSON and refer to metric IDs in the page module.

## Comparison pages and snippet checks

Add a typed `ComparisonPage` module in `site/app/compare/pages/` and register it in `site/app/compare/registry.ts`. Use `readRepositoryFile` for the displayed snippets if the spike already contains them. Every ts0 code pair and integration snippet has a `check(source)`. During static export, the build passes the exact displayed source to each check and waits for it to finish. CI runs the export through `pnpm build`. For guest source, compile and execute it against representative input and assert the result. For host integration, keep the snippet in a real TypeScript file in the site so `pnpm typecheck` checks the same code, then import and exercise it from the snippet check. Use `checkWithNode` for a standalone verifier when it needs runtime imports that Next cannot load in a Server Component. The helper supplies the displayed source on stdin. Shell install commands are displayed separately from TypeScript snippets.
