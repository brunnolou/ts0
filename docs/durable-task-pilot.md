# Durable task pilot

The split and the rebase passed in Node, Chromium, Firefox, and WebKit. `@ts0/core/async` exposes `compileAsync` and the in-memory program API. `@ts0/core/durable` exposes `createRun(program, ...)` and `runDurable`. The built async entry carries no journal code. Both entries share the private program registry and continuation loop.

## How it works

The host compiles with `compileAsync(source, { effects, limits, jsx })`. For in-memory work it awaits `program.call(exportName, args, { signal })` or `program.callWithMetrics`. The effect context contains the occurrence index and the signal. Guest errors reject with `Ts0Error`. A host throw or rejection and a signal abort reject with the original value or reason. In-memory metrics use `committedEffects` to count completed effects.

For restart recovery, the host imports `createRun` and `runDurable` from `@ts0/core/durable`. It persists `createRun(program, exportName, args, { runId, scope })` and calls `runDurable(program, { journal, runId, scope, append, signal })`. The manifest pins the call and definition. Durable effect contexts also carry the run ID, stable key, and opaque `ctx.pending`. The handler returns that token after saving a wait request. Keep the compatible build for an outstanding run.

One continuation loop handles both paths. It maintains the guest stack and a single ledger across awaits, and it snapshots the first accepted reply by value. The durable effect hook checks and replays or appends journal records. In-memory calls bypass the hook, manifest and codec. They share the guest syntax, effect order and logical metrics for the same replies. Journal capacity, storage and suspension are durable concerns.

A completed guest outcome, deterministic guest error, or engine-detected invalid output can close the run with a terminal receipt. `terminal: false` covers an effect exception or rejection, an activation abort, or a failed or refused append, including unknown storage outcomes. The host can retry, abandon, or reconcile. An effect failure retains its original cause for the local host and appends no receipt. Expected business outcomes such as denial and stale version are data. The runner trusts the authoritative journal and requires the host to reauthorize live effects.

Replay equivalence requires the same logical prefix, a compatible host runtime and corresponding later effect replies or recovered destination outcomes. Cancellation and uncommitted calls can change what a host observes. Case conversion uses the host's Unicode tables in both root programs and tasks. Put the runtime and deployment identity into the host scope and route wakes accordingly. The pilot leaves runtime detection to the host.

Journal ingress accepts up to 8 MiB of UTF-8 before parsing. The compact encoding has a separate 8 MiB run budget. Every admitted representation of the same accepted prefix uses the same compact bytes, including delimiters. The runner reserves space for a bounded terminal limit failure from creation onward. It checks the full success receipt before committing and checks known request bytes before dispatch. A reply or completion that exceeds the budget durably closes the run with a bounded failure and the current metrics.

## PR 23 review follow-up

| Finding or API decision                                   | Commit               | Regression evidence                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------------------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime-dependent case conversion                         | `ff4ab2f`, `5defb54` | `refuses a Unicode-sensitive resume from a different host runtime scope` commits a checkpoint for U+A7CF, then refuses the different scope with no further effect. In a separate local process run, Node 24.18.0 refused a Node 22.19.0 approval with `JOURNAL_SCOPE`, zero writes and the original three records. Node 22 then finished with one write. The example scope includes runtime versions and the built adapter fingerprint. |
| Journal formatting affected execution                     | `5defb54`            | `replays an indented near-capacity prefix with the same calls, fuel and exact-fit success` cuts after 64 of 128 effects. Compact and indented input both match the uninterrupted outcome, calls, metrics and final journal. The UTF-8 ingress test refuses over-cap text before parsing, including text under the cap in UTF-16 units.                                                                                                  |
| Completion could run out of space                         | `5defb54`            | The exact-fit test completes at 8,388,608 bytes. The bounded-failure test covers one byte over, a large result, an oversized reply, and refusal before a known oversized request dispatch. Duplicate delivery returns the saved failure without repeating an effect.                                                                                                                                                                    |
| Revoked edit authority prevented outcome recovery         | `ff4ab2f`            | `the run owner recovers the exact write receipt after edit authority is revoked` replays from a separate process and recovers the saved version with one write total. `revoked edit authority prevents a new write` crashes after approval is journaled and before the destination executes, then proves the next activation still requires edit authority.                                                                             |
| Handler errors could look like outer journal refusals     | `5defb54`            | `retries an effect after %s without writing a failure receipt` covers a synchronous provider throw and an asynchronous child activation rejecting with `JOURNAL_SCOPE`. Both return nonterminal `TASK_EFFECT_FAILED` with their cause. The engine-invalid-output test still commits its terminal error, and the first-settlement test keeps a provider rejection accepted before abort.                                                 |
| Forbidden await could escape through a parenthesized base | `5defb54`            | Four `rejects await attached to a parenthesized call or member base` fixtures cover the review's expressions and their sync helper form. The parser requires a direct call operand. The binder verifies position, task context and binding.                                                                                                                                                                                             |
| Activation reads its call from the manifest               | `5defb54`            | `selects the export and canonical arguments from the authorized manifest` resumes a second export with void and negative zero. Manifest-negative fixtures reject invalid exports and arguments, wrong versions, source, grants, settings, limits, run ID and scope.                                                                                                                                                                     |
| Suspension returns a context value                        | `5defb54`, `ff4ab2f` | `presents a stable suspension key before and after restart` covers both plain and native-promise pending replies. The approval example saves the wait request before returning the token.                                                                                                                                                                                                                                               |
| Copy policy belongs to conversion                         | `5defb54`            | `preserves main's synchronous identity, metrics, receiver, span and error behavior` pins the root probe. The task identity tests cover an engine-produced value and a retained host object. The root converters receive the prewarmed cache pair. Task converters omit it. The budget has no copy policy.                                                                                                                               |
| Direct ESM uses a shared guard                            | `45482e6`            | The packed consumer checks NodeNext and Bundler resolution and activates the optional entry after loading the root. The shared guard rejects concurrent entry during the effect and the engine test permits entry while paused. The package layout stayed in place.                                                                                                                                                                     |

### Bugbot findings

- **Shutdown resumes loops after await — did not reproduce.** The three `reports %s and performs no more guest work after the first await` tests in `5defb54` stop a three-item loop by suspension, abort, and failed append. At the VM level, the delegated generator returns `done: true`, releases its argument reservation and spends zero fuel in cleanup. At the runner level, fuel equals the first pause plus the one boundary preparation charge. Only the first effect was invoked, and the post-loop effect was never prepared. Each outcome matches the stop that requested cleanup. The implementation needed no change for this finding.
- **Replay rejects integer-like record keys — did not reproduce.** Two `round-trips the guest key order` tests in `5defb54` exercise numeric keys interleaved with string keys in guest record literals. They check effect arguments and replies on the wire, guest `Object.keys` after JSON round-trip replay, and the committed result on duplicate delivery. The VM's record finalization already orders index keys before string keys. The implementation needed no change for this finding.

The native differential corpus now runs through memory and durable. The two cases check success and first error, host-call order, fuel, peak memory, and effect counts. The durable run repeats those checks over 15 JSON round-trip cuts. The crash-window matrix compares memory with the reply selected by recovery in each pure-effect, mutable-read, and write case. Retained-object and integer-key cases also compare both runners. The codec spy proves a memory call and a guest error leave journal entry points untouched. Memory-specific tests cover abort before and during a wait, late replies, rejection identity, all four limits, interleaved calls and re-entry.

A crash can change a later uncommitted reply. Compare the runners with the same logical inputs and effect replies. At-least-once effects still need destination deduplication and outcome recovery, a shared transaction, or explicit reconciliation after an ambiguous attempt.

## Entry split and safeguards

`async.ts` exports the compiler and in-memory types. Its private `async-program.ts` owns the weak registry and one continuation driver. `durable.ts` owns the manifest, replay hook, receipts and append operations. Both durable functions reject a foreign program with `DurableError(TASK_INPUT)` before reading a journal or dispatching work. A pre-split and final `createRun` produced identical 186-byte journals for a fixture with undefined, negative zero, Unicode and nested records.

The source import check bans transitive async imports of `durable.ts`, `journal-io.ts` and `task-journal.ts`, including type imports. Adding a temporary type import of `Append` from `durable.ts` to `async-program.ts` failed `pnpm lint:imports`. Allowing a transitive journal import from `task-driver.ts` separately failed the async allowlist check. Restoring a temporary `createRun` method that referenced the durable implementation failed the call-only size guard on its `JOURNAL_` marker. The final minified call-only build reports **0 raw bytes** from all three modules.

The original scratch build predicted three files for the split async entry and a 3,913-byte gzip saving. The owner selected the split. The final build moved bounded JSON parsing and append setup to `journal-io.ts` so esbuild keeps them out of the root chunk shared by direct ESM imports. `boundary.ts` remains the only module that actually invokes host functions. `task-journal.ts` still owns validation of parsed journal values.

## Errors from in-memory calls

| Class or rejection  | Codes or origin                                                                                                                                                                                                                                                                                                                                                                                                 | Where the host recognises it                          |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `Ts0Error`          | `INVALID_INPUT`, `INVALID_LIMIT` for unknown options, `MISSING_EXPORT`, `REENTRY_FORBIDDEN`, `UNKNOWN_IMPORT` for a missing compiled effect, `FUEL_EXCEEDED`, `MEMORY_LIMIT`, `EFFECT_LIMIT`, `STACK_OVERFLOW`, `DEPTH_LIMIT`, `TYPE_ERROR`, `RANGE_ERROR`, `DISALLOWED_CALL`, `DISALLOWED_METHOD`, `UNSAFE_DATA`, `NON_FINITE_NUMBER`, `PROMISE_FORBIDDEN`, `CYCLE_DETECTED`, `RESERVED_KEY`, `INTERNAL_ERROR` | Import `Ts0Error` from `@ts0/core`.                   |
| Original host value | An effect throw or rejection, or the signal reason on abort. No package code is added.                                                                                                                                                                                                                                                                                                                          | Handle it using the host's own error types or reason. |

The shared loop raises `Ts0Error(EFFECT_LIMIT)` before dispatching an effect beyond the cap. A durable run stores the same code, message and source span in its terminal receipt.

## Rebase and verification

Rebased from `c68ac3e` onto `origin/main` at `03e72a9`. The README size table conflicted across five commits and was regenerated each time. The limitations conflicts retained main's browser and Unicode measurements and the branch's async and durable rules. The descriptor hardening in `boundary.ts`, main's differential helpers, and the browser setup applied cleanly. All eight descriptor checks use own data properties. The strict CSP page and its parity corpus still cover the same root entries and calls as main.

All three browsers hit the same Vitest instrumentation failure when the budget and codec tests tried to replace ESM namespace exports. Both tests now use Vitest spy mocks with the same assertions. No tests were skipped or marked as expected failures for a browser.

| Runtime               | Core tests | Async and durable tests | Strict CSP and Node parity |
| --------------------- | ---------: | ----------------------: | -------------------------- |
| Node 24.18.0          |        588 |                      76 | Reference engine           |
| Chromium 159.0.8154.6 |        592 |                      76 | Passed, 23 calls           |
| Firefox 159.0         |        592 |                      76 | Passed, 23 calls           |
| WebKit 27.2           |        592 |                      76 | Passed, 23 calls           |

## Bundle and timing measurements

Apple M4 Pro, arm64, Node 24.18.0, pnpm 10.34.5. The comparison base is main at `03e72a9`. Timings are median per-thread CPU time for 60 batches after 10 warmup batches. The benchmark checks values and logical metrics. Effects and storage acknowledgements are immediate.

| Effects | In-memory before µs | In-memory after µs | Durable live before µs | Durable live after µs |
| ------: | ------------------: | -----------------: | ---------------------: | --------------------: |
|      20 |               13.20 |              13.25 |                  40.75 |                 41.50 |
|     100 |               53.00 |              53.90 |                 167.25 |                171.65 |
|     500 |              258.90 |             261.15 |                 815.05 |                826.55 |

| Consumer                     | `pnpm size` gzip before | Gzip after |
| ---------------------------- | ----------------------: | ---------: |
| Root                         |                34,433 B |   34,510 B |
| Async call only, assembled   |                37,387 B |   36,633 B |
| Async and durable, assembled |                39,771 B |   39,701 B |

Main's root source bundle is 34,412 B gzip. The packed sync consumer is 34,491 B gzip versus 34,339 B on main, a 152 B increase. The subsequent `EFFECT_LIMIT` change brought the root source bundle to 120,243 minified bytes and 34,518 gzip bytes, increases of 21 and 8 bytes respectively. The root, async, and durable incremental sizes are 34,510 B, 36,561 B, and 16,569 B gzip, respectively. The sync probe matched results and fuel and peak memory. Reduction over 1,000 values took 167.18 µs on main and 165.74 µs on the branch. The small JSX view took 3.683 µs and 3.861 µs.

Depth counts import edges from the entry to the deepest static dependency. The async and durable entries both import the two shared chunks directly. The async-program chunk also imports the root chunk, giving depth two. The root wrapper imports only the root chunk.

| Direct ESM usage        | Pre-split                  | Combined variant on rebased code | Final split                |
| ----------------------- | -------------------------- | -------------------------------- | -------------------------- |
| Root                    | 2 files, depth 1, 48,883 B | 2 files, depth 1, 48,667 B       | 2 files, depth 1, 48,673 B |
| Async                   | 2 files, depth 1, 56,846 B | 2 files, depth 1, 56,873 B       | 3 files, depth 2, 52,717 B |
| Durable entry only      | —                          | —                                | 3 files, depth 2, 57,573 B |
| Compile and run durably | 2 files, depth 1, 56,846 B | 2 files, depth 1, 56,873 B       | 4 files, depth 2, 57,668 B |

The final async-only import saves 4,156 gzip bytes relative to the combined variant. These are transfer sizes and import-graph counts. Network latency was not measured.

Run the comparison from the repository root with a built checkout of `03e72a9`:

```sh
pnpm --filter @ts0/core build
node packages/core/benchmark/durable-tasks.mjs "$baseline_dir"
pnpm size
```

| Scope in this round, relative to rebased pre-split `c602cdb` | Added | Removed |
| ------------------------------------------------------------ | ----: | ------: |
| Core TypeScript source, including moves between modules      |   791 |     765 |
| Core tests                                                   |    67 |      35 |
| Example runnable source                                      |     4 |       2 |

All requested CI checks passed. The Node monorepo suite passed 881 tests, including the six approval process tests.

## Remaining limits

The pilot provides local execution and replay evidence. It leaves distributed ownership, authenticated human decisions, end-to-end remote idempotency, filesystem power-loss guarantees, browser latency and long-lived upgrade policy unproven. The local demo uses immutable file revisions and a fixed principal. Its revision log has no production retention policy. The portable core does not pick or provision old deployment artifacts.

The original packed-browser byte target remains unmet by 52 bytes against the new main. Aggregate retry and replay budgets, provider spend and deadlines remain host policy.
