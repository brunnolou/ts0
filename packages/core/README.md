# @ts0/core

Beta. Until v1 a release can break the previous one, with no migration path.

Zero-dependency, deterministic, fuel- and memory-metered ts0 (TypeScript-subset) compiler and synchronous sandboxed runtime.

## Features

- Zero `eval`, zero `Function`, zero ambient globals, zero external dependencies.
- Inline TypeScript type erasure with identical semantics in Node, Edge workers, and strict-CSP browsers.
- Unified fuel, memory, and stack ledger (`maxSourceLength`, `maxFuel`, `maxMemory`) with values bounded by construction.
- Capability-based host `imports` with static `program.imports` / `program.exports` inspection and $O(\Delta)$ `WeakMap` structural sharing across calls.

## Usage

Install with `pnpm add @ts0/core`.

<!-- consumer: core.ts -->

```ts
import { compile, type Arg, type Limits } from "@ts0/core"

const limits: Limits = { maxFuel: 20_000, maxMemory: 16_384 }

const program = compile(
  `
  export function sumPositive(xs: readonly number[]): number {
    let total = 0
    for (const x of xs) {
      if (x > 0) {
        total = total + x
      }
    }
    return total
  }
`,
  { limits }
)

const result: Arg = program.call("sumPositive", [[3, -1, 7]])
// => 10

export { result }
```

## Agent skill

The package ships a `ts0` skill for coding agents at
`skills/ts0/SKILL.md`, with task guides and this version's guest reference
and limitations. Point an agent at
`node_modules/@ts0/core/skills/ts0/SKILL.md`, or run `npx skills sync` to link
it into the project's agent skills. Sync finds it through `@ts0/core` or
`@ts0/react`. To install it from GitHub, run
`npx skills add brunnolou/ts0 --skill ts0`.

## API

- `compile(source, options?)` -> `Program`
- Unknown fields in `options` or `options.limits` raise `INVALID_LIMIT` and suggest a supported spelling.
- A string in `options.imports` names an element type usable only as a JSX tag. With `jsx: true`, a tag bound to that import constructs a `{ type, props, children }` descriptor in the VM. String entries require `jsx: true`. Function imports remain callable.
- Set `options.implicitImports` to a module-to-names map such as `{ "@ui": ["Text"] }` to make selected `options.imports` bindings available without an import declaration. Guest bindings take precedence. Referenced bindings appear in `Program.imports`.
- `Program.exports`: sorted exported function names from the entry source
- `Program.imports` is a static dependency list of referenced host functions and element types. It is sorted and deduplicated by `{ module, name }`, using the imported name for aliases.
- `Program.call(exportName, args?)`: accepts top-level `Arg` (`Data | undefined`) values (nested arrays forbid `undefined`; `undefined`-valued record fields are omitted across the boundary) and returns deeply frozen `Arg`
- `Program.callWithMetrics(exportName, args?)` returns the same value in a `CallResult` with frozen `CallMetrics` containing `fuelUsed`, `maxFuel`, `peakMemory`, and `maxMemory`. Memory is measured in engine units, and the peak includes argument and result conversion.
- `currentCallSpan()` returns the frozen, 1-based `SourceSpan` of the guest call site in a host import or in the synchronous portion of an effect handler. Outside that call it returns `undefined`.
- `program.jsxElementSpan(value)` returns the frozen, 1-based `JsxElementSpan` of the opening `<` for an intrinsic or imported element record from that program. With `{ jsx: true, jsxCallSites: true }`, its optional `callSites` array lists the guest JSX component calls active at creation, nearest first. The array and each point are frozen. Library points carry their exact module specifier. Tracking costs one memory unit per guest JSX component call. Copies, deserialized records, fragments and records from other programs return `undefined`.
- `Ts0Error`: structured compile/runtime/boundary error with `code: Ts0ErrorCode`, derived `category: Ts0ErrorCategory`, and optional 1-based `{ line, column, module? }` point `span`
- Import result conversion errors use the guest call-site span. Exported guest result conversion errors include `phase: "guest-result"`. Exceptions from inside the host callback propagate unchanged.

### Shared guest source

Pass a read-only record of guest source strings in `modules`. Each import
specifier matches a key exactly. A library can import another library, refer
to its own private declarations, and use the same host grants as the entry.
Guest functions can be called, used as TSX tags, or passed as guest callbacks.

<!-- consumer: core-modules.ts -->

```ts
import { compile } from "@ts0/core"

const modules = { scoring: "export const score = amount => amount * 2" }
const entry =
  'import { score } from "scoring"; export const total = n => score(n) + 1'
const program = compile(entry, { modules })
program.call("total", [3]) // 7
program.modules // ["scoring"]
```

`program.modules` lists the sorted reachable keys. `program.imports` includes
host imports throughout those sources. The registry admits 64 keys of up to
256 UTF-16 code units each. The entry and each distinct reachable library
count toward one `maxSourceLength`. Initializers share one compile budget.
Synchronous `compile()` evaluates module constants under the configured limits
before mirroring transferable containers in the boundary cache with a separate
allowance of up to `2 × maxMemory` engine accounting units for cache preparation.
Each call shares one fuel, memory and stack budget across all guest functions.

Recompile with updated library text to pick up a shared edit. To fork a
library for one entry, keep its source in that host's local revision and
compile with the local copy. Existing programs retain their compiled revision.
A span inside a library identifies its exact key in `span.module`. An entry
span contains only `line` and `column`.

Guest arguments and import replies are already-decoded data. Cap untrusted
payload bytes at the transport before decoding, and cap record members and
array entries before constructing containers when the decoder supports it.
Apply these caps to remote replies before reading and decoding the full
response. Native reflection materializes all own keys, including symbols
and non-enumerable keys, before the engine can reject a wide record. The
engine's memory ledger measures its own units.

The argument list and fresh arrays crossing into the guest each cost one
fuel unit per 16 entries, rounded up. Eligible frozen engine results reused
by reference still bypass traversal.

String `includes()`, `indexOf()`, `lastIndexOf()`, and `split()` charge fuel
before the native search for its worst case: one unit per 16 character
comparisons, counted as the needle length times the candidate positions. A
one-character needle costs one unit per 16 characters searched.

Array sorting and reversing use the immutable `toSorted()` and `toReversed()` methods. Unknown JSX component diagnostics can suggest names from explicit and implicit imports.

String casing follows the host's Unicode tables. Pin the exact host runtime
when `toUpperCase()` or `toLowerCase()` informs a decision that must agree
across deployments.

JSX descriptors retain child array structure, booleans and numbers. Between JSX tags, `undefined` becomes `null`, including inside nested child arrays.

<!-- consumer: core-jsx-import.ts -->

```ts
import { compile } from "@ts0/core"

const program = compile(
  'import { Card } from "ui"; export const View = () => <Card title="Hi" />',
  { jsx: true, imports: { ui: { Card: "card" } } }
)
const value = program.call("View")
const span =
  value !== null && typeof value === "object"
    ? program.jsxElementSpan(value)
    : undefined

export { value, span }
```

## Decoding a named export

Bind the name once and decode each result in trusted host code. The guest's
return annotation guides authoring and is erased at compile time.

<!-- consumer: core-bind.ts -->

```ts
import type { Arg, Program } from "@ts0/core"

function bindExport<T>(
  program: Program,
  name: string,
  decode: (value: Arg) => T
) {
  if (!program.exports.includes(name)) {
    throw new Error(`Missing guest export "${name}".`)
  }
  return (...args: readonly Arg[]): T => decode(program.call(name, args))
}

export { bindExport }
```

[Boundary identity](../../docs/boundary-identity.md) explains when an input
reference survives a call. Use the [guest reference](../../docs/guest-reference.md)
when authoring guest code. The meter reports successful calls in engine units.
The memory charge depends on guest execution and boundary values, with a one-unit
conversion charge for reusable engine-produced arguments and import replies.
A synchronous container result also charges its full tree size, counting each
shared reference, and keeps that sharing in the host value. An async task result
and an effect reply cross by value, so a repeated reference arrives as a separate
copy. Either way the tree charge can reduce the size of results a call can
return. Host callback time and host heap are outside the meter.

## Source tools

`@ts0/core/source` supports streamed programs and in-place edits.

- `declarationPrefixLength(source, { jsx?, limits? })` measures the syntax that no appended text can change. It returns the offset after the last settled top-level declaration, or 0. A declaration is settled when every token read to decide it was scanned without reading past the end, and no earlier `<` still waits for its lookahead. The offset never shrinks as text is appended, and the declarations before it parse the same in every longer source. An error that more text could still change is deferred. An error raised from settled tokens, and every input, limit and `TROJAN_SOURCE` error, throws as `compile` reports it. Only scanning and parsing run, so compile the slice to find binding and runtime errors such as `DUPLICATE_BINDING`.
- `compilePreview(source, options?)` is `compile` plus `jsxFallback`, an element type name. Each capitalized JSX tag whose name, or member root, resolves to nothing becomes `{ type: jsxFallback, props: {}, children: [] }`, and its attributes and children are not evaluated. Any other reference to an unknown name still raises `UNKNOWN_IDENTIFIER`. It requires `jsx: true`. Grant a preview only inert element types, so it never calls the host.

- `jsxElements(source, { jsx: true, limits? })` parses the complete source and returns frozen handles for named JSX elements in opening-tag order. Each has the written `name`, UTF-16 offsets `start` and `end`, and 1-based positions `line`, `column`, `endLine` and `endColumn`. The start is inclusive and the end is exclusive. `source.slice(element.start, element.end)` includes the entire closing tag or `/>`. Fragments contribute their named descendants.
- Each handle lists its named `attributes` in written order. A literal attribute carries its primitive `value`, including `true` for a bare attribute and `null` for `{null}`. Expression attributes have kind `"dynamic"`. The `children` attribute has kind `"reserved"`. A spread or duplicate sets `propEditsBlocked` to the first blocking reason. All named occurrences stay visible.
- `literalChildren` contains the element’s text and braced primitive literals in source order. Each has a cooked `value` and half-open UTF-16 offsets. Directly nested fragments contribute their literals to the enclosing named element. Root fragments and fragments inside expressions have no owning named element. Pass an original child to `replaceLiteral(child, value)` to rewrite it with escaping and indentation preserved.
- Read `removeBlocked` when displaying a Delete button. Its values are `"not-direct-child"`, `"adjacent-text"` or `undefined`. Structural hints use the inspected syntax. Submitting a change validates the concrete result under the original limits.
- `renameElement(element, name)` rewrites the opening and closing tag names together, preserving the props and children. Self-closing tags and qualified names such as `UI.Card` are supported.
- `removeElement(element)` deletes a direct child of a JSX element or fragment. It rejects expression positions and deletions that would merge, change, or discard neighboring JSX text children.
- `replaceElement(element, jsx)` replaces the selected subtree with one complete named JSX element. The replacement must start at the opening `<` and end at its closing `>`. To insert a sibling, replace the enclosing named element with its updated JSX.
- `setLiteralProp(element, key, value)` inserts or updates a literal attribute. Pass `undefined` to remove it. Primitive values include strings, finite numbers, booleans and null. A spread, duplicate, dynamic target or reserved key blocks the edit.

Each edit returns a `JsxEdit` with the updated `source`, its inspected `elements` and `elementOf(original)`. Use the latter to carry a selection into the new file or make a subsequent edit. A replaced target maps to the replacement. Deleted elements and descendants of a replaced subtree map to `undefined`. Passing a handle from a different inspection raises `INVALID_INPUT`. The host guards the source revision and admits the resulting program and tree.

<!-- consumer: core-source.ts -->

```ts
import { compilePreview, declarationPrefixLength } from "@ts0/core/source"

const partial =
  "export const View = () => <Later />\nconst a = 1\nfunction Later("
const ready = partial.slice(0, declarationPrefixLength(partial, { jsx: true }))
const preview = compilePreview(ready, { jsx: true, jsxFallback: "skeleton" })
const tree = preview.call("View")

export { ready, tree }
```

## Async calls

Use `compileAsync` from `@ts0/core/async` for exported async guest functions. Call `program.call(name, args, { signal })` or `program.callWithMetrics(name, args, { signal })` in memory. Both return promises. Guest errors reject with `Ts0Error`, handler failures reject with the original thrown value, and cancellation rejects with the signal's reason.

A task is an `export async function` or an `export const name = async (...) => ...`. In it, every host call is awaited as a statement or as a whole initializer, assignment or return value. Read a field of the result in the next statement: `const result = await f(...)`, then `result.x`. Effect grants are functions. Effects can return plain data or ordinary native promises from the current realm. Inputs and replies cross by value. The in-memory effect context contains the zero-based occurrence index and signal. An effect may call ts0 again at any point, even before its first `await`: compile a program, call one, or start another task. A synchronous root import cannot (`REENTRY_FORBIDDEN`), because guest frames are still on the stack. Limits apply per call or activation, so a nested program or task gets its own fuel, memory, stack and effect budget and runs on native frames the host owns. Each call shares one fuel, memory, stack and effect budget across all awaits. No journal is needed for an in-memory call.

This example uses a native dialog with a `method="dialog"` form and a confirmation button with `value="delete"`.

<!-- consumer: core-async.ts -->

```ts
import { compileAsync } from "@ts0/core/async"

function confirmThenDelete(
  dialog: HTMLDialogElement,
  deleteRow: (id: string) => Promise<void>
) {
  const program = compileAsync(
    `import { confirm, erase } from "host"
     export async function remove(id: string) {
       const approved = await confirm()
       if (!approved) { return false }
       await erase(id)
       return true
     }`,
    {
      effects: {
        host: {
          confirm: () =>
            new Promise<boolean>((resolve) => {
              dialog.returnValue = ""
              dialog.addEventListener(
                "close",
                () => {
                  resolve(dialog.returnValue === "delete")
                },
                { once: true }
              )
              dialog.showModal()
            }),
          erase: (_context, id) => {
            if (typeof id !== "string") {
              throw new Error("Expected a row ID.")
            }
            return deleteRow(id)
          },
        },
      },
    }
  )
  return (id: string, signal?: AbortSignal) =>
    program.call("remove", [id], { signal })
}

export { confirmThenDelete }
```

## Durable runs

Import `createRun` and `runDurable` from `@ts0/core/durable` to run a program compiled by `compileAsync` with a journal. Persist `createRun(program, exportName, args, { runId, scope })` before dispatch. Activate with `runDurable(program, { journal, runId, scope, append, signal })`. The runner reads the export and canonical arguments from the manifest. Supply an async append that fences by run ID and expected position.

Durable effect contexts also carry `runId`, a stable `key`, and the opaque `pending` value. Narrow the context with `"runId" in ctx` to use these fields. After saving a wait request, return `ctx.pending`. A later activation replays committed replies, then calls the pending effect with the same key.

The runner requires authoritative, correctly keyed history. Equivalent resume behavior also depends on a compatible host runtime and equivalent live replies or recovered destination outcomes. Pin the runtime and include its identity, build and policy in `scope`. Route outstanding runs to the deployment that created them. Resuming with a different scope raises `JOURNAL_SCOPE` before effects are dispatched. The approval example includes Node, V8, ICU and Unicode versions in its scope. [Durable approval runtime scope](../../examples/durable-approval/cli.mjs#L29)

A committed terminal receipt closes the run. `terminal: false` covers an effect throw or rejection, an activation abort, and failed or refused journal storage, including an unknown commit outcome. Reload authoritative history before retrying or reconciling. Effects may run again if their reply was never committed. Deduplicate writes at their destination using the effect key. The host owns the journal, current authorization, exclusive ownership, and decisions about when to wake, abandon, or retry.

The runner accepts up to 8 MiB of UTF-8 journal text. It charges the compact encoding against a separate 8 MiB run budget and reserves room for a terminal failure. An over-limit read appends nothing. Reload the same history as compact JSON to resume or read its existing receipt. The direct ESM entries share the same execution guard: a root import cannot start a task or a run, while an effect may call any program. The [approval example](../../examples/durable-approval) shows a file-backed adapter and restart tests.

<!-- consumer: core-durable.ts -->

```ts
import type { compile } from "@ts0/core"

async function verifyDurable(compileSync: typeof compile) {
  const view = compileSync("export function view() { return 7 }")
  const { compileAsync } = await import("@ts0/core/async")
  const { createRun, runDurable } = await import("@ts0/core/durable")
  const task = compileAsync(
    'import { read } from "tools"; export async function run() { return await read() }',
    { effects: { tools: { read: () => view.call("view") } } }
  )
  const identity = { runId: "example-run", scope: "example:policy-v1" }
  const root = compileSync(
    'import { start } from "host"; export function run() { return start() }',
    {
      imports: {
        host: {
          start: () => {
            try {
              createRun(task, "run", [], identity)
            } catch (error) {
              if (error instanceof Error && "code" in error) {
                return String(error.code)
              }
            }
            return "unguarded"
          },
        },
      },
    }
  )
  if (root.call("run") !== "REENTRY_FORBIDDEN") {
    throw new Error("The packed entries must share the active execution guard.")
  }
  if ((await task.call("run")) !== 7) {
    throw new Error("An in-memory effect may call a program.")
  }
  const journal = createRun(task, "run", [], identity)
  const records = JSON.parse(journal) as unknown[]
  const result = await runDurable(task, {
    ...identity,
    journal,
    async append({ expectedPosition, record }) {
      if (expectedPosition !== records.length - 1) {
        return false
      }
      records.push(record)
      return true
    },
  })
  if (result.status !== "done" || result.value !== 7) {
    throw new Error("A durable effect may call a program.")
  }
}

export { verifyDurable }
```
