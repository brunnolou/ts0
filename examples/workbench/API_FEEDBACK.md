# Workbench API feedback

## Resolved

- **Core metering.** The workbench shows fuel and modeled peak memory from `callWithMetrics`. The lab still measures compile and sample execution time separately.
- **Core export decoding.** The workbench binds the named rank export and decodes each result before joining it to host incidents. `Program.call` still deliberately returns `Arg`.
- **Guest language guidance.** The [guest reference](../../docs/guest-reference.md) lists the supported syntax and intrinsics, immutable array methods, and repairs for syntax and fuel errors.
- **React catalog typing.** The catalog determines the registry and discriminates host commands through the reducer.
- **React retries and JSX spans.** The resolver emits `widget-retry`; an invalid uppercase JSX prop points to its component call. Unknown JSX names can suggest catalog bindings.
- **React slot reuse.** The workbench retains the accepted tree and its input snapshot. `SectionStream` also accepts server-resolved initial slots. Each slot evaluates again when its live input changes.
- **React URL rules.** `prop.safeUrl` is available. The workbench keeps its narrower HTTPS or root-relative policy.
- **DOM scope integration.** Explicit grants and turn intents default to denial. The scope decodes the step envelope, enforces the density enum and records operations with `onTrace`. The state-to-projection density check stays with the host. The browser driver forwards announcements to the workbench live region.

## Open

- **Guest editing.** TypeScript completion still needs a subset-aware language service and guest declarations derived from the host contract. Keep compile diagnostics separate from sample execution diagnostics.
- **Core telemetry.** The current meter covers successful calls. Per-phase costs and metrics on failed calls remain open.
- **Core data conversion.** Each guest call converts its plain host input independently. Consider reusable validated snapshots if measurement shows that conversion dominates live ticks.
- **React diagnostics.** Final-tree validation errors from handwritten descriptors can still lack a guest source span.
- **React telemetry.** `renderTree` can display an accepted tree. Views do not expose an engine meter alongside that tree.
- **React live validation.** Candidate generation uses the data snapshot at the start of the run. The dashboard evaluates an accepted view against current data if that snapshot has changed.
- **DOM diagnostics.** Policy errors have a phase, path and slot where available. Projection errors still lack a guest source span.
- **DOM React wiring.** Ref leases, event normalization, and resize observation are still wired by the workbench.
- **DOM scope binding.** Each browser or replay scope compiles separately because guest imports close over the scope. A shared compiled module would need explicit capability rebinding.
