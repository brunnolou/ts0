# ts0

`ts0` runs a deterministic subset of TypeScript and TSX in-process. `@ts0/core` compiles source into a private resolved AST and evaluates it under fuel, memory, and stack bounds. `@ts0/react` validates and streams catalog-backed React views. `@ts0/dom` provides scoped DOM capabilities and drivers for browsers and headless hosts.

## Principles

1. **Source-only, single trust boundary.** Both TypeScript source passed to `compile()` and runtime inputs crossing `boundary.ts` are untrusted (decoded host data, never exotic Proxies). Validate fail-closed on input and output; never persist or parse executable IR wire formats.
2. **Zero ambient authority.** Never expose `eval`, `Function`, `window`, `document`, `globalThis`, prototypes, or unguarded host objects. All host capabilities enter exclusively through call-position function imports snapshotted into `Map`s. String imports in synchronous TSX name inert element types.
3. **Strict layer & package separation (`pnpm lint:imports`).**
   - `@ts0/core` Front (`errors.ts`, `ast.ts`, `scan.ts`, `parse.ts`, `bind.ts`, `link.ts`) never imports runtime or boundary.
   - `@ts0/core` Runtime (`budget.ts`, `value.ts`, `intrinsics.ts`, `vm.ts`) uses shared AST and error definitions. It never imports the scanner, parser, binder, or boundary, and never inspects raw host data.
   - `@ts0/core` Boundary (`boundary.ts`) is the sole core module allowed to inspect host data or invoke `HostFn`.
   - `@ts0/core` Async and durable execution use `task-front.ts` in the front layer and `vm-task.ts` in the runtime layer. `async.ts`, `async-program.ts`, `durable.ts`, `journal-io.ts`, `task-driver.ts`, `task-journal.ts`, and `task-types.ts` are boundary-adjacent. The async entry and its dependencies never import the journal or durable entry, including type imports. A journal enters only as text through the bounded parse in the dedicated `journal-io.ts` boundary module. The journal modules validate the structure of the parsed JSON values and never receive raw host objects as journal data. Every journal value that reaches the VM goes through the boundary's normal conversion. Only `boundary.ts` invokes host functions.
   - `@ts0/dom` (`packages/dom/src/*`) has zero external runtime dependencies (only `import type` from `@ts0/core`), zero top-level browser global reads (SSR/edge-safe), and enforces schema-allowlisted patches and preflighted atomic turns.
   - `@ts0/react` (`packages/react/src/*`) uses `@ts0/core` at runtime only in `compile-view.ts` and React at runtime only in `react-adapter.ts`. It has no top-level browser global reads. The catalog admits returned view trees and serialized seed data. Program-scoped JSX positions are diagnostic metadata only.
   - `@ts0/style` (`packages/style/src/*`) has zero external runtime dependencies and no top-level browser global reads. Input and policy output share the same structural checks. Webref is used only by the development generator.
   - `@ts0/ai` (`packages/ai/src/*`) is the optional AI SDK and Zod adapter. The sync and async tool entries stay independent of React, and the async entry has no durable imports. The package has no top-level browser global reads.
4. **Zero dependencies & domain-agnostic core.** `@ts0/core` has zero external runtime dependencies and zero React, DOM, CSS, or UI framework dependencies.

## Workflow

Normal development loop: `code -> pr -> review -> address`.

1. **Code** on a branch, keeping layer boundaries clean and running `pnpm format`, `pnpm lint:imports`, `pnpm typecheck`, `pnpm build`, and `pnpm test`.
2. **PR**: open a pull request ready for review against `main`.
3. **Review**: wait for CI checks, Cursor Bugbot, and Codex review (trigger with `@codex review` on a new push if needed).
4. **Address**: fix all valid findings with regression tests in one verified push, update review threads, and confirm CI + review bots are clean before merging (merge only with maintainer approval).

## Limitations

`docs/limitations.md` lists what ts0 does not do. Update it in the same pull request whenever a change adds a limitation, removes one, or changes its kind (Design, Gap, or Unmeasured).

## Choosing between designs

When more than one design works, pick the one that is lean, fast, and clean for the host.

- **Lean.** The least code and the fewest concepts that solve the real problem. No speculative options, no mode flags, no second way to do the same thing.
- **Fast.** No cost on a path that does not use the feature. Measure before claiming.
- **Clean for the host.** One obvious API, behavior that never depends on hidden state, and nothing the host has to work around.

Reject a design that needs a hack to hold together: a special case that patches a symptom, machinery whose only job is to hide a mismatch, or a rule that cannot be stated in one sentence. When the clean design costs a limitation, take the limitation and record it in `docs/limitations.md`.

## Copy, Diagrams & Examples

- **Product-first explanations.** Explain `ts0`'s own model directly (host, boundary, grants, VM, catalog) instead of leading with a fictional domain (such as a billing or invoice app) that looks like part of `ts0` or forces readers to translate concepts back to the product. Keep domain scenarios strictly inside clearly labeled examples.
- **Separate host and guest visually.** In code examples and layouts, never mix host code and guest code in the same panel or code block. Give host and guest distinct visual containers and clear layout boundaries.

## Compatibility

Until v1, ts0 keeps no compatibility with its own earlier versions. When a decision changes, remove the old form in the same change: no fallback, no alias, no deprecation path, no migration. Each input has one accepted form. Describe a removal in the pull request, not in the code and not in `docs/limitations.md`. Every package is versioned as a beta prerelease until then.

## Estimates

Estimate work in lines of code, source and tests separately. Never estimate in hours, days, or weeks.

## Stack & Conventions

Follows the Vercel stack and conventions:

- Node >=22 (`.nvmrc` pins `24`), pnpm 10.34.5 (`pnpm` only; never npm, yarn, or bun).
- TypeScript `~5.9.3` (`tsconfig.base.json`), ESM only, `esbuild` + `tsc -p tsconfig.build.json` builds, Vitest (`test/*.test.ts`), Prettier (`semi: false`, double quotes, `trailingComma: "es5"`, `printWidth: 80`).
- List named exports at the bottom of each file with `export { ... }` and `export type { ... }`. Never use `export *`. Guest source that a host streams, such as `examples/story/src/seed-story.tsx`, exports at each declaration instead, so a streamed preview can render each finished declaration.
- Use braces for every `if` and kebab-case for file names.
