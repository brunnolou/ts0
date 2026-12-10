# Async tasks, durable runs, DOM and style

Each of these has its own section of a package README. Read it before writing code: this page only says when to reach for each one and what tends to go wrong.

## Async tasks: `@ts0/core/async`

Use `compileAsync` when a guest must wait on the host mid-run, like asking the user to confirm before a delete. Read "Async calls" in `node_modules/@ts0/core/README.md`.

- The guest writes `export async function name(...)` or `export const name = async (...) => ...`. Every host call is awaited as a whole statement, initializer, assignment or return value: write `const result = await f(...)`, then use `result`. Guest promises, async helpers and parallel awaits don't exist.
- Effects are functions `(context, ...args)` that may return plain data or a native promise. `context` holds the zero-based occurrence index and the `signal`. An effect may compile or call programs, even before its first `await`. Each nested call gets its own budget, so the host bounds that work.
- Call with `program.call(name, args, { signal })`. One call shares one fuel, memory and stack budget across all its awaits, and allows up to `maxEffects` effects (1,024 by default).
- A view cannot `await`. For data a stateless view needs, suspend in a host import or a registered component instead (the React README's Suspense section).

## Durable runs: `@ts0/core/durable`

Use `createRun` and `runDurable` when a task must survive a restart, like an approval that waits days for a person. Read "Durable runs" in `node_modules/@ts0/core/README.md`.

- Persist the journal from `createRun` before dispatch, and supply an `append` that fences by run ID and expected position.
- Effects run at least once across interruptions. Deduplicate writes at their destination with the context's stable `key`.
- Put the runtime identity, build and policy in `scope`, and route an outstanding run to the deployment that created it.
- The host owns storage, authorization, wake-ups and retries. The runner has none of them.

## DOM capabilities: `@ts0/dom`

Use `@ts0/dom` when guest logic must measure, focus or scroll real elements without seeing them. Read `node_modules/@ts0/dom/README.md`.

- The host attaches each element to a named slot with an explicit grant: `scope.attach("pane", node, { read: true })`. Omitted grants are denied.
- The guest imports `measure`, `focus`, `scrollIntoView`, `preventDefault` and `announce` from `@ts0/dom/guest`. Compile it with `imports: { "@ts0/dom/guest": scope.imports }`.
- `scope.run(turn, step, project)` validates the guest's `{ state, effects }` and the projected patches before admitting a revision, and `scope.flush(revision)` applies it. A turn that emits effects lists their kinds in `allowedIntents`.
- Declare attributes such as `id`, `name`, `for` and `popovertarget` as enums, never free strings. The built-in blocklist doesn't cover them.

## Style policy: `@ts0/style`

Use `@ts0/style` when a guest or user may supply inline CSS. Read `node_modules/@ts0/style/README.md`.

- `sanitizeStyle` returns checked declarations, and `styleAttribute` returns a string for `setAttribute("style", …)`. Invalid input throws `StyleError` with a `code`.
- The default policy admits `position`, `z-index` and viewport units, so a style can cover the page. Pass a `policy` that allow-lists the properties and values the app needs.
- Set the result as an attribute. Never write it into a stylesheet.
