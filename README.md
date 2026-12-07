# ts0

Beta. Until v1 a release can break the previous one, with no migration path.

**Run AI-generated TypeScript & TSX safely inside your app.**

**Zero eval. Zero iframes. Zero core runtime dependencies.**

Build dashboards people can reshape, AI-generated React widgets, scoped DOM
primitives, and user-authored rules. The compiler and runtime
(`@ts0/core`) run a deterministic subset of TypeScript and TSX in-process in
browsers under strict CSP, Edge runtimes, SSR, and Node. Add `@ts0/react` to
validate and stream views into your existing React app, or `@ts0/dom` to grant
guest code scoped access to layout and focus. Use `@ts0/style` for safe inline
CSS.

## Why ts0?

- **JSON UI schemas** like `json-render` and A2UI give agents a safe vocabulary
  for components, actions, and data bindings. A custom filter, metric, or layout
  rule outside that vocabulary needs a host extension. With ts0, an agent can
  write the rule in TypeScript or TSX, compile it once, and rerun it on live data.
  Small views can execute and validate in microseconds. [json-render catalogs](https://json-render.dev/docs/catalog) · [A2UI catalogs](https://a2ui.org/guides/defining-a-catalog/)
- **iframe and WASM sandboxes** support broader guest runtimes. Frames add a
  message boundary between the guest and React and require separate SSR
  integration. WASM engines can ship hundreds of KB in binaries and occupy
  multiple MB installed, and browser compilation under strict CSP requires
  `'wasm-unsafe-eval'`. The ts0 core runs in-process, grants
  explicit capabilities, and preserves `===` identity for unchanged ts0 values
  passed back into the runtime. [QuickJS package sizes](https://github.com/justjake/quickjs-emscripten#reducing-package-size) · [CSP for WebAssembly](https://w3c.github.io/webappsec-csp/#can-compile-wasm-bytes)

## Quick start

See the [guest reference](docs/guest-reference.md) for accepted syntax,
intrinsics, capabilities, and diagnostic repairs. Name guest files
`name.ts0.ts`, `name.ts0.tsx` for TSX, or `name.ts0.md` for streamed TSX
sections, so TypeScript tooling keeps working and tools can find the subset.
Run the [Ops Workbench](examples/workbench/README.md) to see core, React, and
DOM working together. Coding agents can read the `ts0` skill that ships in
`@ts0/core`. [Agent skill](packages/core/README.md#agent-skill)

### AI-generated and streaming React UI

Let the model write the widget. Your app defines the components and validates
their props and handlers. Register your own React components or controls from
`@ui-sdk/react`. A handler such as `onPress` crosses the boundary as plain data.
React creates the callback on the host side. Stateful guests can pass reducer
state back to controlled props.

<!-- consumer: root-react.tsx -->

```tsx
import type { ReactNode } from "react"
import {
  compileTsxView,
  defineCatalog,
  prop,
  Ts0View,
  type CatalogRegistry,
} from "@ts0/react"

const catalog = defineCatalog({
  components: {
    Button: {
      props: { onPress: prop.command(["approve"]) },
      children: true,
    },
  },
  commands: { approve: { payload: { id: prop.number() } } },
})

const view = compileTsxView(
  `export const View = (data: { id: number }) =>
    <Button onPress={{ type: "approve", payload: { id: data.id } }}>
      Approve request {data.id}
    </Button>`,
  { catalog }
)

const components = {
  Button({ onPress, children }: { onPress: () => void; children?: ReactNode }) {
    return <button onClick={onPress}>{children}</button>
  },
} satisfies CatalogRegistry<typeof catalog>

function Approval({
  id,
  onApprove,
}: {
  id: number
  onApprove: (id: number) => void
}) {
  return (
    <Ts0View
      view={view}
      data={{ id }}
      components={components}
      onCommand={({ payload }) => onApprove(payload.id)}
    />
  )
}

export { Approval }
```

Here `prop.command(["approve"])` routes the catalog's `approve` command to
`onCommand` so the app can approve the request. For local interactions, a
slider with `onChange: prop.action(prop.number())` can bind
`onChange={{ type: "setCoverage" }}`. When the slider calls `onChange(12)`,
`onAction` receives `{ type: "setCoverage", value: 12 }` for the
`useReducer` dispatch.

Pass new data to `Ts0View` to reuse the compiled widget. To display widgets as
the model finishes writing them, feed its chunks to `SectionStream` or consume
`streamTsxSections` directly. [React package guide](packages/react/README.md)

### User- or AI-authored TypeScript logic

Host an editable scoring rule. Compile it once, inspect the capabilities it
references, then run it whenever the input changes.

<!-- consumer: root-core.ts -->

```ts
import { compile } from "@ts0/core"

const program = compile(
  `
  import { clamp } from "@host/math"

  type Ticket = { impact: number; urgency: number }

  export function priority(ticket: Ticket): number {
    return clamp(ticket.impact + ticket.urgency, 0, 100)
  }
  `,
  {
    imports: {
      "@host/math": {
        clamp: (value, min, max) =>
          Math.min(Math.max(Number(value), Number(min)), Number(max)),
      },
    },
    limits: { maxSourceLength: 4_096, maxFuel: 5_000, maxMemory: 1_024 },
  }
)

console.log(program.imports) // [{ module: "@host/math", name: "clamp" }]
const priority = program.call("priority", [{ impact: 70, urgency: 45 }])
console.log(priority) // 100

export { priority }
```

[Core package guide](packages/core/README.md)

### Scoped DOM primitives

The host attaches elements to `SlotRef` leases with explicit grants. Guests can
`measure` an allowed slot and queue `focus`. The browser driver uses
`ResizeObserver` to report size changes, while the headless driver supplies
repeatable measurements for SSR and replay. Each turn validates every slot
patch before any writes are applied. [DOM package guide](packages/dom/README.md)

<!-- consumer: guest/dom.ts -->

```ts
// The host supplies scope.imports and calls reveal during scope.run().
import { focus, measure } from "@ts0/dom/guest"

export const reveal = (slot: string) => {
  focus(slot)
  return measure(slot)
}
```

## Packages and bundle size

Measured by `pnpm size` using minified browser ESM targeting ES2022. Incremental
sizes exclude dependencies. Assembled sizes include dependencies, including
React for `@ts0/react`. The async rows compare a call-only consumer with one
that imports both async and durable. Regenerate the table with `pnpm size:docs`.

<!-- size-table:start -->

| Package                                                       | Incremental gzip-9 | Assembled gzip-9 |
| ------------------------------------------------------------- | -----------------: | ---------------: |
| [`@ts0/core`](packages/core/README.md)                        |           36,314 B |         36,314 B |
| [`@ts0/core/async (call)`](packages/core/README.md)           |           38,173 B |         38,254 B |
| [`@ts0/core/async (call + durable)`](packages/core/README.md) |           17,077 B |         41,356 B |
| [`@ts0/react`](packages/react/README.md)                      |           14,281 B |         53,810 B |
| [`@ts0/dom`](packages/dom/README.md)                          |            8,175 B |          8,175 B |
| [`@ts0/style`](packages/style/README.md)                      |            5,504 B |          5,504 B |

<!-- size-table:end -->

## Security model

- **Explicit capabilities.** Guest code has no access to `eval`, `Function`,
  ambient globals, or prototypes. The host grants synchronous functions through
  `imports`. Inspect statically referenced capabilities in `program.imports`.
- **Source-only execution.** `compile()` erases TypeScript annotations during
  parsing and builds a private AST. The VM keeps records, arrays, and closures
  separate. The boundary blocks `__proto__`, accessors, Promises, and non-finite
  numbers. Pass plain decoded data and keep host Proxies outside the boundary.
- **Bounded work.** Set `maxSourceLength`, `maxFuel`, and `maxMemory`. The
  compiler and VM enforce depth limits for the AST, values, and call stack.
  Bound untrusted arguments and import replies at the transport or decoder
  before creating JavaScript objects. Native key enumeration consumes host
  memory before engine limits can reject oversized records.
- **Fail-closed UI.** The React catalog validates the component tree, props,
  and declarative actions. The DOM scope validates effect batches and
  schema-allowlisted slot patches before committing a turn.

## Security testing

ts0 has had two agent-run security reviews and no external audit. The
[security review](docs/security-review.md) records every finding with a
reproduction, what held, and how to repeat the tests.
[Limitations](docs/limitations.md#security-posture) lists what ts0 does not
protect against.

The latest review, on 2026-12-06, found 0 Critical, 2 High, 5 Medium, and 7
Low findings. Both High findings and one Medium are fixed. Four Medium
findings are open in the React, DOM, and style packages. Core has no open High
or Medium finding.

| Test                                                       | Size                                 | When it runs                                            |
| ---------------------------------------------------------- | ------------------------------------ | ------------------------------------------------------- |
| Attack corpus: guest escape attempts and hostile host data | 360 cases                            | Every `pnpm test`, and in Chromium, Firefox, and WebKit |
| Generated guest programs from fixed seeds                  | 2,800 per run, 161,000 in the review | The same. `TS0_SECURITY_FUZZ_RUNS` sets the size        |
| Generated sources for the compiler                         | 18.3 million                         | Once, during the review                                 |

Each guest attempt and generated program must end in a `Ts0Error` or return
frozen plain data, and must leave the host prototypes unchanged.

Common failures checked:

- **Prototype pollution.** Held. `__proto__` and `constructor` paths through
  keys, spread, and parsed JSON left the host prototypes unchanged.
- **Reference leaks.** Held. Results and import arguments are frozen copies.
  No function, symbol, or host object came back.
- **Ambient authority.** Held. `eval`, `Function`, `globalThis`, `process`,
  `require`, and `import()` are rejected.
- **Capability misuse.** Held. An import cannot be stored, renamed, or passed
  as a callback, and an ungranted name fails to compile.
- **Host data that runs code.** Held. Getters, thenables, and class instances
  are rejected, and no getter ran.
- **Data changed after validation.** Held. A value is copied as it crosses, so
  a later host change does not reach the guest's copy.
- **Re-entry.** Held. A host import cannot call back into the guest.
- **Resource exhaustion.** The memory, stack, and source limits held. Three
  CPU cases were found and fixed: string search, a stream header pattern, and
  TSX lookahead. One is open in React suspension retries.
- **Injection through rendered output.** The React catalog and the DOM policy
  rejected unknown components, unknown props, and script and navigation sinks.
  Three findings on style and attribute handling are open.

## Development

`pnpm lint:imports` checks all four packages using the TypeScript AST. Core
separates the compiler front end, VM, and host boundary. DOM has no external
runtime imports. The React package uses core and React at runtime. The Style
package has no runtime imports outside its own source.

```sh
pnpm install
pnpm format
pnpm lint:imports
pnpm typecheck
pnpm build
pnpm test
pnpm size
```

After building, run the core suite and strict CSP checks in Chromium, Firefox,
and WebKit.

```sh
pnpm exec playwright install chromium firefox webkit
pnpm test:browser
```

`pnpm bench:browser` builds core and React and writes engine and React
rendering measurements to `browser/dist/benchmark.json`. See the
[React benchmark scenarios](browser/README.md).
