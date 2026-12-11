# ts0 boundary security review

A later review on 2026-12-06 tested this boundary adversarially and found
CPU-exhaustion flaws that this review did not. The
[security review](security-review.md) records both reviews and the current
findings.

## Verdict

The tested compiler and VM rejected ambient authority and kept guest values separate from host objects across Node and three browser engines. I would use this version for user-authored rules and views with narrowly authorized imports, bounded data, and a host that can tolerate losing the current execution. For mutually hostile tenants sharing a service, put compilation and execution behind a separately terminable process with enforceable resource limits.

Reviewed `e4b9c9c269c5761a2c95b7c858f05bd708c6ffd5` on 2026-12-05, after fetching and rebasing onto `origin/main`. This includes the URL app merged during the review. The threat model covers guest source, decoded arguments, and user-originated import replies. The host controls grants, callbacks, catalogs, drivers, and durable storage.

## Findings

**0 Critical · 0 High · 2 Medium · 3 Low.** These counts cover observed behavior, including two deployment-dependent risks and one documented portability limitation. No test demonstrated a sandbox escape, service outage, production disclosure, or unauthorized charge.

### Medium 1 — A record's keys are materialized before its memory check

Core requests an array of **all** own keys before checking the record's width. The limit can reject the record after the host engine has allocated that array and enumerated the object. A caller sharing the process pays this cost even when the guest body never receives the data. The React catalog and Style package use the same ordering for decoded records. The DOM view validator additionally walks descriptors before checking its slot count.

**Observation.** A read-only trace wrapped the native key enumeration during a normal internal conversion. For `marshalCallArgs([{ year: 2026, units: 4 }], budget)`, the native call returned `["year", "units"]` while `peakMemory` was 1 (the outer argument slot). After conversion it was 13. The ordering is observed. Increased transient heap use for wider inputs is inferred from the native allocation. Peak RSS and a failure threshold were not measured.

**Host condition.** Ordinary decoded records suffice. Operational impact depends on the maximum size the host accepts from callers or returns from an import. **Fix.** Cap request and reply sizes during ingestion, before constructing the decoded object. Publish that prerequisite for the object API. Preserve symbol and accessor rejection. Where the library owns the decoder, enforce member and byte limits during decoding.

Evidence: `packages/core/src/boundary.ts:691`, `packages/core/src/boundary.ts:991`, `packages/react/src/catalog.ts:196`, `packages/style/src/style.ts:151`, `packages/dom/src/policy.ts:75`, `packages/dom/src/policy.ts:621`.

### Medium 2 — Host error text enters the generator's repair feedback

The resolver includes the original message from a host exception in its next call to the widget generator. A connector can put internal identifiers, paths, or request details in an error. A host that forwards repair feedback to a model or client can disclose those details outside the original connector's trust boundary.

**Observation.** `formatRenderError(new Error("sample connector detail"))` returned `{"code":"RENDER_ERROR","category":"runtime","message":"sample connector detail"}`. The existing resolver test verifies delivery of the feedback object to the failed slot's next generation attempt. The host-import test verifies exception identity is preserved. No external service received test data.

**Host condition.** A granted callback or custom parser must produce sensitive diagnostics, and the host must expose feedback to a less-trusted recipient. The resolver wires the retry automatically. **Fix.** Keep detailed host failures in host diagnostics. Give the generator a stable public error code and safe message. Classify exceptions from custom schema parsers at the point they are caught, before their text becomes a catalog error.

Evidence: `packages/react/src/compile-view.ts:339`, `packages/react/src/catalog.ts:599`, `packages/react/src/resolver.ts:47`, `packages/react/src/resolver.ts:66`, `packages/react/test/repair-diagnostics.test.ts:85`, `packages/react/test/resolver.test.ts:297`.

### Low 1 — Array conversion work is absent from fuel consumption

Fresh dense numeric arrays require descriptor inspection and copying for each element. A host sizing request quotas by reported fuel alone will undercount this work. Array length is checked against remaining memory first, so this path still has a configured bound.

**Observation.** An ordinary count function produced the following public metrics with default limits and fresh arrays.

```js
const p = compile("export const count = rows => rows.length")
for (const n of [4, 16, 64]) {
  const rows = Array.from({ length: n }, (_, i) => i)
  const { value, metrics } = p.callWithMetrics("count", [rows])
  console.log(value, metrics.fuelUsed, metrics.peakMemory)
}
// 4  6  8
// 16 6 20
// 64 6 68
```

**Host condition.** No host mistake is required for the discrepancy. Its security impact depends on using fuel to limit CPU independently of memory. **Fix.** Charge a predictable unit of fuel per batch of fresh entries before walking them. Preserve the documented constant-cost path for eligible frozen outputs.

Evidence: `packages/core/src/boundary.ts:647`, `packages/core/src/boundary.ts:662`, `packages/core/src/value.ts:244`, `packages/core/src/value.ts:261`.

### Low 2 — Story Studio's development chat spends the server's model budget without caller authentication

The Vite development route accepts chat requests and uses the configured provider key. It checks request shape and origin where supplied, caps the body at 1 MiB, and cancels work on disconnect. The route has no caller identity, per-caller quota, or concurrency limit. This concerns the example host. The exported static site and preview server omit the middleware.

**Observation.** The existing loopback test uses a mock provider and an ordinary client with no application credentials. Its assertions passed for HTTP 200 and the streamed text `Hello back.`. The risk of charges is inferred for an exposed, keyed development server.

**Host condition.** An operator must enable a real key and make the development server reachable by an untrusted client. **Fix.** Document the local-only assumption next to the key setup. Any shared deployment should authenticate callers and enforce a provider spend limit and concurrent-request cap.

Evidence: `examples/story/vite.config.ts:12`, `examples/story/server/chat.ts:111`, `examples/story/server/chat.ts:134`, `examples/story/test/chat-route.test.ts:116`.

### Low 3 — Supported Node versions disagree on Unicode casing

The same program and input produced different data on two supported Node versions. This matters when comparing canonical identifiers or replaying decisions across deployments. It is an existing, documented limitation.

**Observation.** `compile("export const upper = s => s.toUpperCase()").call("upper", [String.fromCodePoint(0xa7cf)])` returned U+A7CF on Node 22.19.0 (Unicode 16.0) and U+A7CE on Node 24.18.0 (Unicode 17.0).

**Host condition.** Divergence requires different Unicode tables. Security impact requires using the derived value across an authorization or replay boundary. **Fix.** Pin the runtime for decisions that use casing and include its identity in durable scope. The approval example already includes Node, V8, ICU and Unicode versions.

Evidence: `packages/core/src/intrinsics.ts:163`, `packages/core/src/intrinsics.ts:187`, `examples/durable-approval/cli.mjs:29`, `packages/core/test/durable.test.ts:488`.

## What held

- **Compiler and capabilities.** The regression corpus rejected ambient globals, dynamic execution, ungranted imports, and first-class use of callable imports. Computed keys, destructuring, spread, JSX, and template coercion stayed within the guest value model. The builtin table tests covered every listed builtin and the string and array method lists. Grant snapshots survived changes to the host's input object. See `packages/core/test/security.test.ts` and `packages/core/test/invariants.test.ts`.
- **Bounds.** Source, token, node, value-depth, and stack edge tests passed. Browser cases included rejected deep expressions and a string allocation refused before construction. String conversion, array callbacks, sort comparisons, object spread, and transient reservations have dedicated tests. These cases establish the reported error for the checked inputs. They do not measure total native heap usage.
- **Conversion, identity, and errors.** Accessor rejection left getter counters untouched. Cycles, sparse arrays, promise-like values, and closures were rejected in the relevant fixtures. Fresh checks on typed arrays, boxed numbers, and symbol keys returned `UNSAFE_DATA`. NaN returned `NON_FINITE_NUMBER`, and `Object.is(result, -0)` was true for a scalar round-trip. Deep freezing, rejection under tighter target limits, recovery after host exceptions, and same- and cross-program re-entry checks passed. See `packages/core/test/boundary.test.ts:498`, `packages/core/test/boundary.test.ts:553`, and `packages/core/test/limits-determinism.test.ts`.
- **Async and durable execution.** The suite exercised effect limits, abort versus settlement, malformed journals, replay disagreement, and append refusal. Journal text is byte-checked before parsing. The approval example's restart, stale-document, duplicate-delivery, and revocation tests passed. Real authorization, storage ownership, and effect deduplication remain host responsibilities. See `packages/core/src/journal-io.ts:39`, `packages/core/src/task-journal.ts:213`, and `examples/durable-approval/approval.test.mjs`.
- **Rendering and DOM.** Catalog validation, serialized seed admission, action payloads, and reducer lifetimes passed their suites. The DOM policy rejected forbidden sinks even when listed in a schema. Style tests covered direct input and policy output. The Story example validated generated utility CSS, and its browser smoke flow passed on all three engines. See `packages/dom/test/policy.test.ts:162`, `packages/style/test/style.test.ts:172`, and `packages/react/test/section-stream.test.ts:1538`.
- **Shared URL apps.** The app adds an opaque-origin sandboxed frame around the in-process VM. The frame checks the parent's window and origin before accepting source. Its configured CSP blocks form submissions and connections. Compressed links enforce the 64 KiB limit as bytes emerge from decompression. The smoke fixture checks that using its local reducer keeps the top-level URL intact and that recorded network requests use GET and omit its source marker. See `examples/url-app/src/frame.ts:34`, `examples/url-app/src/program-url.ts:66`, `examples/url-app/vercel.json:29`, and `examples/url-app/scripts/browser-smoke.mjs:98`.

## Coverage and open questions

Tests ran against a temporary archive of the reviewed commit with the frozen lockfile. The build, import-layer check, typecheck, packed consumer check, and site smoke test passed. The Node-side suites passed **1,180 tests** across the libraries and examples. A first run overlapped with the packaging check rebuilding core and failed to import a transiently missing build artifact. The complete rerun passed after packaging finished. The browser core suites passed **1,842 test executions** across Chromium, Firefox, and WebKit. Each also passed strict-CSP comparisons for 23 synchronous calls and three async/durable cases, and the URL app smoke test. The registry audit reported zero advisories across 330 dependencies at review time.

- **Resource accounting.** The compiler has separate source, token, node, and depth caps. Compile latency, peak RSS under contention, and time to recover a terminated tenant need measurements on the intended hosts. A later measurement at `8b279a1` attributed 63 ms of an 84 ms conversion for a 60,000-key record to numeric key sorting. Temporary egress entries still merit instrumentation. The native sort and intermediate entry list are visible at `packages/core/src/value.ts:332` and `packages/core/src/boundary.ts:869`.
- **URL app allocations.** The outer shell sends the fragment to the frame before the child applies its length checks. The Tailwind adapter caps candidates before compilation and checks generated CSS length after compilation. Apply the cheap fragment-length check on both sides and measure native allocations on accepted stylesheets. Neither a browser stall nor excess heap consumption was established. See `examples/url-app/src/main.ts:28` and `examples/url-app/src/guest-tailwind.ts:107`.
- **Seed provenance.** The live React seed path associates a compiled view with source and catalog identity. Reuse compares catalog identity while a mounted slot also has import grants and compile limits. Hosts may reuse a catalog across principals. Verify policy identity before reusing compiled seeds across those scopes. Cross-principal invocation was not established. See `packages/react/src/compile-view.ts:125`, `packages/react/src/react-adapter.ts:405`, and `packages/react/src/react-adapter.ts:546`.
- **Trusted integration surfaces.** Direct `renderTree` requires a previously admitted tree. Its public parameter is structurally typed. Durable journals require an authoritative host store. The review did not exercise forged host handles, mutated host prototypes, or live JavaScript Proxies. Those fall outside the documented decoded-data contract.
- **External coverage.** The released packages' boundaries, example integrations, and local site were in scope. Production IAM, TLS, tenant quotas, provider billing, live storage, and browser-engine internals were unavailable here. The old `packages/ui-sdk` primitive compiler is absent from this revision. The current React SDK integration was covered by its suite. This review used normal fixtures and the project's existing security corpus. It did not include new exploit development, a sustained stress campaign, or a formal isolation proof.

## Hardening and test infrastructure, in priority order

1. **Protect the host process.** Cap decoded input at its transport or decoder, including import replies. For hostile tenants, test that the supervisor can terminate compilation or evaluation, reclaim memory, and still serve another tenant within its deadline.
2. **Make conversion cost measurable.** Add assertions for fuel per batch of array entries and trace when temporary allocations occur relative to budget checks. Measure native heap and elapsed time separately from the VM ledger for representative wide records, arrays, sorting, and result conversion.
3. **Keep internal errors out of automatic repair.** Use synthetic diagnostic markers in tests. Assert that internal markers stay in host logs and that the generator, stream events, and browser fallback receive only public diagnostics.
4. **Bind reusable work to its authority.** Test seed reuse under a changed import policy, lowered limits, and changed tenant. Assert that policy-sensitive work uses the current grants. Include revoked permissions and stale approval delivery in the host's integration suite.
5. **Extend the existing differential corpus.** Generate small, valid programs and plain-data trees with fixed seeds. Check results, error codes, scope cleanup, and stable metrics across cold and warm runs. Keep engine-specific Unicode cases explicit and run the corpus across supported Node majors and browser engines.

## Verification of the local fixes

The findings above describe commit `e4b9c9c`. The following results apply to the working-tree changes based on that commit.

| Finding  | What changed and what the host must still do                                                                                                                                                                                                                                                                                                |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Medium 1 | DOM checks the slot count before inspecting each descriptor. The durable reader checks record count before copying entries, and Story chat checks body size before decoding. Native key enumeration for decoded records can still allocate a full key list. Bound arguments and import replies at ingress.                                  |
| Medium 2 | Automatic repair feedback, stream events, and view error callbacks redact host import failures. Custom prop parsers produce a public prop diagnostic with the guest location where available. Trusted direct calls retain the original host import exception.                                                                               |
| Low 1    | The boundary charges fuel before walking fresh argument lists, array values, and import replies. Nested arrays are charged separately. Reusing an eligible engine snapshot keeps the constant-cost conversion path. The metering change advances the durable engine revision to 3. Resume revision 2 journals on their original deployment. |
| Low 2    | Story chat requires a loopback listener, peer, and Host. A public listener rejects requests before they reach the provider. A local forwarding proxy can still expose a loopback service, so keep keyed development chat off shared tunnels.                                                                                                |
| Low 3    | Casing still uses the host Unicode tables. The approval example pins the runtime in its durable scope. Regression tests check the runtime identifiers and refusal to resume with a different scope. Hosts that need identical casing must pin the runtime.                                                                                  |

Compared all seven published entry points against the audited commit, including runtime exports and reachable TypeScript declarations. The public signatures matched. In the project's gzip-9 measurements the largest assembled increase was React, from 50,387 B to 50,770 B (+383 B, 0.76%). React alone grew by 360 B (3.02%). [Bundle measurements](../README.md#packages-and-bundle-size)

The final checkout passed 1,194 Node tests and 1,851 browser test executions, strict-CSP comparisons, and the Story Studio and URL app smoke tests in Chromium, Firefox, and WebKit. The build, typecheck, import-layer checks, and static site smoke test also passed.
