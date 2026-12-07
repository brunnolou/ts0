# React rendering benchmark

Run `pnpm bench:browser` from the repository root. The command builds core and
React and runs production React in headless Chromium, Firefox, and WebKit under
the same strict CSP as the engine benchmarks. Results are in the `react` section
for each engine in `browser/dist/benchmark.json`.

The list renders identical markup at 50, 500, and 2,000 rows. It measures an
immutable update to one row and an update to every row.

- **Native** uses a React list with memoized React rows. **Split** uses the same
  React list with a memoized `Ts0View` per row. Both receive stable records for
  unchanged rows.
- **Eager** uses a single `Ts0View` with a local guest row function. The guest
  evaluates the entire list for either workload.
- **Native store** and **Guest store** subscribe to host-owned snapshots by row
  ID using `useSyncExternalStore`. The guest list uses a `Ts0View` to render keyed
  catalog row components that each subscribe and mount their own `Ts0View`.

The whole-list guest programs use the core hard fuel and memory ceilings and a
larger catalog node limit at all three row counts. Split row calls and the
nesting probe use default limits.
Timings come from 20 samples after five warmups. Each sample times `flushSync`,
including evaluation, React rendering, DOM mutations, and notifications in the
store variants. Data preparation and DOM verification are outside the timer.
The timer stops at commit, without waiting for layout or paint. Guest evaluation
counts are verified on each update. The eager row-body count comes from its
unconditional map.

The nesting workload keeps 64 leaves fixed and wraps them in zero through six
catalog components. Each sample updates the text in every leaf through a
`Ts0View`. A separate `callWithMetrics` on the same guest source records
`fuelUsed` and `peakMemory` for each depth. Both are engine units.

## Baseline

2026-12-04 on an Apple M4 Pro with 24 GiB RAM, macOS 27.2.1, and React 19.3.1.
The list columns show p50 milliseconds for a single-row / full update at 500
rows. Nesting shows p50 milliseconds at depths 0 → 6. A zero is below the
browser clock's resolution.

| Headless engine       | Native    | Eager       | Split      | Native store | Guest store | Nesting   |
| --------------------- | --------- | ----------- | ---------- | ------------ | ----------- | --------- |
| Chromium 159.0.8154.6 | 0.1 / 0.3 | 18.4 / 18.5 | 0.1 / 15.1 | 0.0 / 0.4    | 0.1 / 14.8  | 0.3 → 1.5 |
| Firefox 159.0         | 0.0 / 0.0 | 28.0 / 29.0 | 0.0 / 24.0 | 0.0 / 1.0    | 0.0 / 22.0  | 0.0 → 2.0 |
| WebKit 27.2           | 0.0 / 0.0 | 18.0 / 17.0 | 0.0 / 13.0 | 0.0 / 0.0    | 0.0 / 13.0  | 0.0 → 2.0 |

From depth 0 to 6, `peakMemory` rose from 4,850 to 27,174 and `fuelUsed` rose
from 391 to 417 in all three engines.
