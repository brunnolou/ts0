<p>
  <img src="./assets/logo.svg" alt="ts0" width="40" height="40" />
</p>

# `ts0`: Safe TypeScript runtime for malleable AI apps

Run AI- and user-generated TypeScript and TSX safely inside your app, without `eval`, iframes, or separate VM infrastructure.

`@ts0/core` compiles and runs a deterministic subset of TypeScript in-process, whether you're in Node.js, at the edge, or in a browser under a strict CSP. Pair it with `@ts0/react` to validate and stream views using your own React components, `@ts0/dom` for scoped element measurement and focus, `@ts0/style` for safe inline CSS, or `@ts0/ai` for ready-to-use Vercel AI SDK tools.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/diagram-dark.svg" />
  <img alt="Four stacked layers: Backend for data and services, ts0 on the server for rules and workflows, Frontend that sends code to ts0, and ts0 in the browser for views and interactions." src="./assets/diagram-light.svg" />
</picture>

**[Read the docs](https://ts0.dev/docs)** · **[Subset at a glance](https://ts0.dev/subset)** · **[Compare](https://ts0.dev/compare)** · **[Try the examples](https://ts0.dev/#examples)**

## Why ts0

Letting users or models reshape an app after it ships usually forces a tradeoff. JSON UI schemas keep things safe, but as soon as someone needs a custom filter, formula, or layout rule, you have to extend the schema. Iframes and WASM sandboxes can run broader code, at the cost of message boundaries, heavier bundles, separate SSR wiring, and CSP friction.

Custom AI languages lock you into today’s models and drop their coding and design intuition. Models already write good TypeScript and TSX — with `ts0`, you compile that code once and run it right where your app lives, under fuel, memory, and capability limits, improving automatically with every new model release.

## Install

`ts0` is in beta. Until v1, releases can include breaking changes without a migration path.

Install the core runtime:

```bash
pnpm add @ts0/core
```

Add adapters as you need them: `@ts0/react` for React views, `@ts0/dom` for scoped DOM access, or `@ts0/style` for safe inline CSS.

Then give your coding agent the `ts0` skill:

```bash
npx skills add brunnolou/ts0 --skill ts0
```

The skill also ships inside `@ts0/core` (`npx skills sync` links it from `node_modules`).

## Examples

### React views

Define a catalog of components and commands your app allows, compile the generated TSX, and render it with `<Ts0View>`. Event handlers cross the boundary as plain data so guest code never receives real callbacks.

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

Pass updated `data` to `<Ts0View>` to reuse the compiled view without recompiling. If a model is still streaming its response, feed chunks into `streamTsxView`, `SectionStream`, or `streamTsxSections` to render as declarations arrive. See the [React guide](packages/react/README.md).

### Shared guest modules and direct editing

Compose malleable UI in three layers — rigid host catalog primitives, shared malleable guest libraries via `modules`, and each page’s local view — and let users edit literal props or static JSX structure directly without an LLM round-trip. With `jsxCallSites: true`, `view.sourceOf(node)` returns both the component definition and the enclosing `callSites` chain. `@ts0/core/source` exposes `jsxElements()`, `setLiteralProp()`, `replaceLiteral()`, `renameElement()`, `removeElement()`, and `replaceElement()` (kept out of the `@ts0/core` root bundle).

<!-- consumer: root-hybrid-edit.ts -->

```ts
import { jsxElements, setLiteralProp } from "@ts0/core/source"
import { compileTsxView, defineCatalog, prop } from "@ts0/react"

const catalog = defineCatalog({
  components: {
    Card: { children: true },
    Badge: { props: { threshold: prop.number() } },
  },
})

const kpiModule = `export function Kpi({ threshold }: { threshold: number }) {
  return <Card><Badge threshold={threshold} /></Card>
}`
const pageSource = `import { Kpi } from "lib:kpi"
export const View = () => <Kpi threshold={14} />`

const view = compileTsxView(pageSource, {
  catalog,
  modules: { "lib:kpi": kpiModule },
  jsxCallSites: true,
})
const tree =
  view.initialState === undefined
    ? view.render()
    : view.render(undefined, view.initialState())
const span = view.sourceOf(tree)
const caller = span?.callSites?.[0]
const usage = jsxElements(pageSource, { jsx: true }).find(
  (el) => el.line === caller?.line && el.column === caller?.column
)
const updatedPage = usage
  ? setLiteralProp(usage, "threshold", 20).source
  : pageSource

export { updatedPage }
```

### AI SDK tools (`@ts0/ai`)

Give any Vercel AI SDK agent bounded TypeScript execution (`run_ts`) or coding-agent tools for editing a live `@ts0/react` view (`read_view`, `edit_element`, `edit_view`, `write_view`, `list_components`).

- **Outline-first reads:** `read_view({})` returns top-level declaration ranges instead of dumping the full file; models read a single `declaration` or line range, reserving `full: true` for whole-file rewrites.
- **Shared human + AI primitives:** `edit_element` runs the same `@ts0/core/source` edits (`set_prop`, `remove_prop`, `set_text`, `rename`, `replace`, `remove`) used by a host inspector, guarded by `expected_tag` and returning `lineDelta`.
- **Selection-aware edits:** Pass a clicked element from `view.sourceOf()` through `formatSelectionContext()` so the model sees both the clicked element and its component call site and edits in one tool call with zero file reads.

See the [`@ts0/ai` guide](packages/ai/README.md).

### TypeScript logic

Compile a scoring rule, filter, or workflow once, check which host functions it calls via `program.imports`, and run it whenever inputs change.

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

See the [core guide](packages/core/README.md) for async host calls, durable runs, and metrics.

### Scoped DOM access

Give guest code permission to measure or focus specific elements without exposing `document`. It uses `ResizeObserver` in the browser and includes a headless driver for SSR and tests.

<!-- consumer: guest/dom.ts -->

```ts
// The host supplies scope.imports and calls reveal during scope.run().
import { focus, measure } from "@ts0/dom/guest"

export const reveal = (slot: string) => {
  focus(slot)
  return measure(slot)
}
```

See the [DOM guide](packages/dom/README.md).

To see everything working together, try [ts0.app](https://ts0.app/), [Story Studio](examples/story/README.md), or the [Ops Workbench](examples/workbench/README.md), or read the [guest language reference](docs/guest-reference.md).

## Packages and bundle size

Minified browser ESM targeting ES2022. Incremental sizes exclude dependencies. Assembled sizes include ts0 dependencies. The `@ts0/react` measurement includes React. The `@ts0/ui-sdk` measurement excludes UI SDK and React peers.

<!-- size-table:start -->

| Package                                                       | Incremental gzip-9 | Assembled gzip-9 |
| ------------------------------------------------------------- | -----------------: | ---------------: |
| [`@ts0/core`](packages/core/README.md)                        |           38,128 B |         38,128 B |
| [`@ts0/core/async (call)`](packages/core/README.md)           |           39,816 B |         39,899 B |
| [`@ts0/core/async (call + durable)`](packages/core/README.md) |           17,324 B |         42,997 B |
| [`@ts0/ui-sdk`](packages/ui-sdk/README.md)                    |           23,339 B |         69,710 B |
| [`@ts0/react`](packages/react/README.md)                      |           16,028 B |         57,002 B |
| [`@ts0/dom`](packages/dom/README.md)                          |            8,290 B |          8,290 B |
| [`@ts0/style`](packages/style/README.md)                      |            5,449 B |          5,449 B |
| [`@ts0/ai`](packages/ai/README.md)                            |            1,192 B |         39,023 B |
| [`@ts0/ai/async`](packages/ai/README.md)                      |            1,371 B |         40,936 B |
| [`@ts0/ai/react`](packages/ai/README.md)                      |            7,199 B |         48,652 B |
| [`@ts0/ai/view-script`](packages/ai/README.md)                |           15,375 B |         60,169 B |
| [`@ts0/ai/preview`](packages/ai/README.md)                    |            6,922 B |         13,101 B |

AI adapter measurements exclude the AI SDK and Zod peer dependencies. `@ts0/react` is an optional peer of `@ts0/ai` and is required for `@ts0/ai/react`.

<!-- size-table:end -->

## Security

Guest code has no access to `eval`, `Function`, ambient globals, or prototypes. It can only call the host functions and render the components you explicitly provide, and every run is bounded by source size, fuel, memory, and stack limits.

`ts0` has gone through automated security reviews and fuzzing, but has not had an external audit yet. See the [security review](docs/security-review.md) for current findings and test coverage, and [limitations](docs/limitations.md) for what `ts0` does not cover.

Please do not open public issues for security vulnerabilities. Follow [SECURITY.md](SECURITY.md) to report them privately.

## Development

See [Releasing](docs/releasing.md) for package changesets and npm releases.

```bash
pnpm install
pnpm format
pnpm lint:imports
pnpm typecheck
pnpm build
pnpm test
```

To run the browser and strict CSP suite across Chromium, Firefox, and WebKit:

```bash
pnpm exec playwright install chromium firefox webkit
pnpm test:browser
```
