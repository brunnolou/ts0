---
name: ts0
description: Builds apps that run model-written TypeScript and TSX with ts0. Covers running untrusted programs with @ts0/core, rendering and streaming model-written React views against a catalog with @ts0/react, async and durable tasks, scoped DOM and style policy, and writing the system prompt, component listing, tool descriptions and error feedback that make an app's model write valid guest code. Use whenever a project has @ts0/* installed or the user mentions ts0.
---

# Build with ts0

ts0 runs a deterministic subset of TypeScript and TSX inside an app, with no `eval` and no iframe. The host compiles untrusted source, grants it named capabilities, and runs it under fuel, memory and stack limits. `@ts0/core` is the compiler and runtime. `@ts0/react` validates model-written views against a catalog of the app's components, then renders or streams them. `@ts0/dom` grants scoped DOM operations and `@ts0/style` validates inline CSS.

Two kinds of code meet in a ts0 app. **Host code** is the app: it compiles, grants, validates and renders. **Guest code** is what the app's model or its users write, and ts0 runs it. You write host code, and the prompt and tool descriptions that steer the model toward guest code that compiles.

## Read first

These files ship with the installed version. Prefer them to anything online or remembered: ts0 is a beta, and until v1 a release can break the previous one.

- [references/guest-reference.md](references/guest-reference.md) is what guest code can use: syntax, built-ins, capabilities and a repair for every error code. It is generated from the engine's own tables.
- [references/limitations.md](references/limitations.md) is what ts0 does not do, and what to do instead.
- `node_modules/@ts0/<package>/README.md` for each installed package (`core`, `react`, `dom`, `style`) documents the host API with examples. Its relative links into the repository's `docs/` don't resolve in `node_modules`: the two that matter are the references above.
- The types are in `node_modules/@ts0/<package>/dist/*.d.ts`. Don't read compiled JavaScript in `dist/*.js`. When the README and types don't answer, write a small test that tries it.

If no `@ts0` package is installed, install `@ts0/core`, and `@ts0/react` for React views, with the project's package manager. Pin exact versions.

## Pick your path

1. **Run model-written logic as a program**, like a scoring rule, a filter or a transform: [references/run-programs.md](references/run-programs.md).
2. **Render model-written TSX in React**, like a widget, a report or a dashboard: [references/render-views.md](references/render-views.md).
3. **Stream that TSX** while the model writes it: [references/streaming.md](references/streaming.md), after path 2.
4. **Async and durable tasks, DOM capabilities or style policy**: [references/async-dom-style.md](references/async-dom-style.md).

Every app whose model writes guest code also needs:

5. **Prompt the model**: [references/prompting.md](references/prompting.md).

## Rules for every path

- **No ambient authority.** Never hand a guest `globalThis`, `window`, `document`, `fetch`, a client object or anything with methods. Capabilities enter only as named host imports, each a function you wrote that does one thing.
- **Authorize every call.** A guest can call a granted import with any arguments it computes. Validate the arguments and check the user's permission inside the import, on every call. `program.imports` lists which imports a source uses, not what it will pass.
- **Validate at the boundary, both ways.** Cap untrusted input at the transport (bytes, then members and entries) before it reaches a call or a view's data. Decode every guest result in host code: guest type annotations are erased, not checked.
- **Fail closed.** A compile, runtime or catalog error means nothing new renders and nothing runs. Keep the last accepted view or show a fallback, and send the error back to the model. Never render guest output that failed, and never loosen a catalog prop to make a guest pass.
- **Catalog leaves, guest composition.** Put browser behavior in catalog components you register: inputs, charts, popovers, anything with refs, effects or events. Let the model write composed components as guest functions in its own source. A guest declaration with a catalog name replaces that name for that source, and the host validates only the expanded tree.
- **Stay within budget.** Calls run under fuel and memory limits (100,000 fuel and 65,536 memory units by default), and a catalog admits 512 nodes per tree by default. Aggregate and shape data before it reaches components. Raise a limit only after measuring with `callWithMetrics` or `renderWithMetrics`.
- **Check limitations before promising a feature.** When a feature needs something on [references/limitations.md](references/limitations.md), say so and use its "Instead" column.
- **Name guest files `name.ts0.ts`.** Use `name.ts0.tsx` for TSX and `name.ts0.md` for a Markdown file of streamed TSX sections. The compound extension keeps TypeScript tooling working and lets tools find the subset.
- **Never route around the engine.** Don't rewrite guest source to strip syntax ts0 rejects, and never add `eval`, `new Function` or a second interpreter. Fix the prompt, or grant a capability.

## When you're done

1. **Typecheck and test.** Add a test that compiles a real guest source with the app's actual catalog or imports and checks the result or tree, and one that checks a bad guest (an unknown component, a forbidden global, an over-budget loop) fails with the expected code.
2. **Try the prompt.** If you wrote or changed a prompt, run one or two real generations through compile and render, or say that you couldn't.
3. **Report** each command you ran with its exit code, the limits you set and why, each capability you granted and what it authorizes, and anything the READMEs, types or guest reference got wrong or left out.

## When ts0 has a bug

Signs: an `INTERNAL_ERROR`, a guest that the guest reference allows fails, a README example fails, or a type and its README disagree. Work around it so the task still finishes, then offer to report it:

> This looks like a bug in ts0: <one sentence>. Want me to report it? I'll show you the issue before I file it.

Offer once for each bug. Never file an issue, or comment on one, without a yes from the user. To report it:

1. Reproduce it in one small test that holds only ts0 code: no product names, data, paths, URLs or keys from the app.
2. Compare the installed version in `node_modules/@ts0/core/package.json` with `npm view @ts0/core version`. A newer release may already fix it.
3. Search with `gh issue list --repo brunnolou/ts0 --state all --search "<two or three words>"`. If an issue matches, give the user its link and stop.
4. Show the user the title and body: package and version, the reproduction, the README or guest reference sentence it contradicts, and the actual result. File it with `gh issue create --repo brunnolou/ts0` only after a yes.

A bug that lets a guest escape, such as reaching a global, calling something it wasn't granted or running past a limit, doesn't go in a public issue. Tell the user and stop: they report it privately to the maintainers.
