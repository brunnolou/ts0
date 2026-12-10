# Render model-written TSX in React

Use `@ts0/react` when the model writes a view. The guest returns a tree of catalog components, the host validates it against the catalog, and React renders the host's own components. `node_modules/@ts0/react/README.md` has the full API and the examples to copy.

## Steps

1. **Define the catalog.** `defineCatalog({ components, commands })` names every component a guest may use. Each one declares:
   - `props` with `prop.*` schemas. Props are required by default. Use `prop.optional`, `prop.nullable`, `prop.array`, `prop.object` or a custom parser for the rest, and `prop.safeUrl()` for every URL.
   - `children: true`, or `{ allowed: ["Item"], max: 4 }` to restrict them.
   - `within: ["Root"]` for a part that must sit inside its root.

   Grant state and layout props only. Keep selectors, elements, functions, refs, `render` and free-form `style` strings out of the catalog: declare numeric or enum props and map them to `style` in the host component.

2. **Register the React components.** `const components = { … } satisfies CatalogRegistry<typeof catalog>`. Type each one with `CatalogComponentProps<typeof catalog, "Name">`.
3. **Compile once per source.** `compileTsxView(source, { catalog })` looks for the export `View`. Catalog names are available to the guest without an import. Pass `exportName`, `limits` or `extraImports` when needed.
4. **Render.** `<Ts0View view={view} data={data} components={components} onCommand={…} onAction={…} onError={…} fallback={…} />`. Replace the `data` reference when the data changes. `fallback` covers render errors only. Wrap the view in `Suspense` when a component or import can suspend.
5. **Test the real thing.** Compile a guest source with the app's catalog and check `view.render(data)` returns the tree you expect. Check that an unknown tag fails with `UNKNOWN_COMPONENT` or `UNKNOWN_IDENTIFIER` and a bad prop with `INVALID_PROP`.

## Actions and commands

A guest binds a handler prop with a descriptor, `{ type, payload? }`. The host turns it into a callback. Two kinds:

- **An action** is a message for the guest's reducer, as in `useReducer`. Declare `onChange: prop.action(prop.number())` and the guest binds `onChange={{ type: "setCoverage" }}`. When the control calls `onChange(12)`, the action is `{ type: "setCoverage", value: 12 }`. A stateful view passes it to the guest reducer first, then to `onAction`. A stateless view passes it to `onAction` only. The guest picks the action type.
- **A command** asks the host to do something. Declare `onPress: prop.command(["approve"])` and `commands: { approve: { payload: { id: prop.number() } } }`. `onCommand` receives the validated `{ type, payload }`. Only catalog command types are admitted. Treat a command like a capability call: authorize it in the host.

Callbacks stay callable after a new render. When a sink does async work, capture a revision when binding and drop calls from retired revisions.

## Stateful views

A guest that keeps local state exports `initialState(data)` and `reducer(state, action)` together, and `View(data, state)`. With only one of the two, compiling fails with `MISSING_EXPORT`. Each `Ts0View` mount owns its state. Changing `data` keeps the state, and replacing the compiled view starts over from `initialState`.

- **Persist** with `defaultState` (a decoded snapshot) and `onStateChange(next, action)`. Store the snapshot next to its guest source.
- **Step state yourself** with `view.initialState(data)`, `view.reducer(state, action)`, `view.render(data, state)` and `view.restoreState(snapshot)` when the host must check a state before publishing it. `view.initialState !== undefined` tells the two kinds apart.
- A stateful guest and its libraries can reference only catalog elements as host imports. Section streams and dashboard slots take stateless views only.

## Without `Ts0View`

- `view.render(data)` returns the validated tree, and `view.renderWithMetrics(data)` returns it with the call's fuel and memory.
- `renderTree(tree, components, { onAction, onCommand, onError })` renders a tree its catalog already admitted.
- `nodeAttributes(node)` on `Ts0View`, `SectionStream` or `renderTree` returns a plain object of lowercase `data-*` attributes for each rendered element, such as the line and column from `view.sourceOf(node)`. Values are strings, finite numbers or booleans. A name the node already has as a prop, action or command, in any letter case, throws, so keep host attribute names out of the catalog's prop schemas. Fragments get none, and a function component must forward them to its root element. Pass a stable function, since a new one re-renders the whole tree.
- `actionFor(node, prop, value)` rebuilds an action from a recorded control input, for replay without a DOM.
- `serializeTree(tree)` gives an inert descriptor for SSR. The client validates it again before rendering it.

## Errors and budget

`formatRenderError(error)` returns `{ code, category, message, span }` for any compile, runtime or catalog error. A catalog error points at the nearest element's opening tag when the element came from the current source, and its message starts with the path to the failing element. Errors from host callbacks get a generic message, so log the detail in host code.

`view.renderWithMetrics(data)`, or `view.renderWithMetrics(data, state)` for a stateful view, returns `{ tree, metrics }` from one guest call: the same validated tree as `render`, with `fuelUsed`, `maxFuel`, `peakMemory` and `maxMemory`. Use it wherever the host accepts a new source, and keep the metrics with the accepted view. A view that hits a limit throws with no metrics, so report the last accepted view's numbers with the error.

`view.sourceOf(node)` returns the 1-based `{ line, column }` of the JSX opening tag that created an element of a tree this view returned, including elements built inside a guest component. For an imported component, use the additional `module` key to select its library source. Use it to highlight the code behind a selected element, or to send the model that line when the user asks to change one element. With `jsxCallSites: true`, the optional `callSites` array locates the active guest JSX component calls, nearest first. Use each point’s `module` to select its source, or the entry source when absent. Text, fragments, copied records and nodes from another view return `undefined`.

<!-- consumer: skill-inspect-view.ts -->

```ts
import type { Arg } from "@ts0/core"
import type {
  CatalogConfig,
  StatelessTsxView,
  ValidatedTreeNode,
} from "@ts0/react"

function inspectView(
  source: string,
  view: StatelessTsxView<CatalogConfig>,
  data: Arg
) {
  const { tree, metrics } = view.renderWithMetrics(data)
  const lineOf = (node: ValidatedTreeNode): string | undefined => {
    const span = view.sourceOf(node)
    return span && `${span.line}: ${source.split("\n")[span.line - 1]}`
  }
  return { tree, metrics, lineOf }
}

export { inspectView }
```

## Keep views small

The default tree limits are 512 nodes, 32 levels and 4,096 characters per string, and the defaults for fuel and memory are 100,000 and 65,536 units. A view that maps every row of a large dataset runs out of one of them. Have the guest aggregate in one pass and pass shaped rows to a catalog chart or table, or aggregate on the host and pass the summary as data.
