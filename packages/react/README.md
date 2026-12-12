# @ts0/react

Beta. Until v1 a release can break the previous one, with no migration path.

Compile raw TSX with ts0, validate its output against a catalog, and render
it with React 18 or later. The same compiler runs in browsers, Edge runtimes,
SSR, and Node. React and `@ts0/core` are the only runtime imports.

Install with `pnpm add @ts0/react react react-dom`. In a TypeScript React app
with JSX compilation, also install matching `@types/react` and
`@types/react-dom`.

<!-- consumer: react.tsx -->

```tsx
import {
  compileTsxView,
  defineCatalog,
  prop,
  Ts0View,
  type CatalogComponentProps,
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
    <Button onPress={{type: "approve", payload: {id: data.id}}}>Approve</Button>`,
  { catalog }
)

const components = {
  Button({
    onPress,
    children,
  }: CatalogComponentProps<typeof catalog, "Button">) {
    return <button onClick={onPress}>{children}</button>
  },
} satisfies CatalogRegistry<typeof catalog>

const element = (
  <Ts0View
    view={view}
    data={{ id: 42 }}
    components={components}
    onCommand={(command) => console.log(command.type, command.payload.id)}
  />
)

export { catalog, components, element }
```

`compileTsxView` looks for the named export `View` by default. Pass
`exportName`, core `limits`, or `extraImports` as needed. Supply shared TSX
source through `modules`, for example `{ cards: "export const Stat = p => <Big count={p.n}/>" }`.
An entry can then use `import { Stat } from "cards"`. Library components
expand into the same validated catalog tree. `view.modules` lists the
reachable keys. Use a new modules record when a library changes. The catalog's
uppercase component names are available implicitly alongside partial imports
from `@ui` (or the configured module). Guest declarations and explicit imports
take precedence. Set `autoImport: false` to require explicit imports.
`view.render(data)` reuses the compiled program and validates its output for
stateless views. `view.renderWithMetrics(data)` returns `{ tree, metrics }`,
with the fuel and peak memory of the same guest call. `view.sourceOf(node)`
returns a `JsxElementSpan` for the JSX opening tag that created an element
of a tree this view returned, including elements built inside a guest
component. A library position also carries its exact key in `module`. It returns `undefined` for text, fragments, copied records and
nodes from another view. `Ts0View` memoizes evaluation by view, data and any local state.
Replace the data reference when it changes. Updating components or callbacks
rebuilds the React elements from the evaluated tree.

### Inspect and edit a rendered element

Compile an editor view with `jsxCallSites: true` to capture the guest JSX
component calls active when an element was created. If the page calls
`<Card/>`, which calls `<Badge/>`, which returns a `<p>`, the definition
point from `sourceOf` locates the paragraph. Its `callSites` array locates
`<Badge/>` first and `<Card/>` second. Each point in a library carries its
`module` key. The array is absent when no guest JSX call was active.
Children created before a call keep their own origin. A render callback
inherits the calls active when it runs.

```ts
import { jsxElements, setLiteralProp } from "@ts0/core/source"

const view = compileTsxView(source, { catalog, modules, jsxCallSites: true })
const tree = view.initialState
  ? view.render(data, view.initialState(data))
  : view.render(data)
const location = view.sourceOf(tree) // or pass a selected descendant
if (location) {
  const point = location.callSites?.[0] ?? location
  const snapshot = point.module === undefined ? source : modules[point.module]
  const elements = jsxElements(snapshot, { jsx: true })
  const element = elements.find(
    (tag) => tag.line === point.line && tag.column === point.column
  )
  if (element) {
    const snippet = snapshot.slice(element.start, element.end)
    const edited = setLiteralProp(element, "title", "New title").source
  }
}
```

Use the snippet and offsets as context for a model, or use the edited source
for a synchronous inspector change. Apply either result against the same
source revision, then recompile and render to validate the new view. A call
site inside `map` is shared by every row created at that site. To edit text
forwarded through a prop, inspect the caller’s element at that point and read its typed `attributes`. Computed props require a
source or input-data edit.

To find an element's node or source from the DOM, pass `nodeAttributes` to `Ts0View`,
`SectionStream` or `renderTree`. It runs once per rendered element and returns
host attributes for it. Fragments get none. React receives them as props, so a
function component must forward them to its root element. Use this instead of
wrapper elements, which break flex, grid and child selectors.

```ts
// Define it once, outside render, so React can keep the rendered tree.
const nodeAttributes = (node: ValidatedElementNode) => {
  const span = view.sourceOf(node)
  return span && { "data-line": span.line, "data-column": span.column }
}
// Later: element.dataset.line points at the JSX that produced the element.
```

Each key must be a lowercase `data-` name and each value a string, a finite
number or a boolean. The function returns a plain object or `undefined`.
Anything else throws a `CatalogError`, and so does a key the node already has
as a prop, action or command in any letter case. A guest can pass a `data-*`
prop only when its catalog declares that name, so keep host attribute names out
of the catalog's prop schemas and a guest cannot spoof them. Pass a stable
function: a new one each render re-renders the whole tree. Without the option,
rendering does no extra work.

Compiled views and resolver output go through catalog validation before React
renders them. Hydration validates serialized slot trees before admission.
`renderTree(tree, components, { onAction, onCommand })` takes a tree already
admitted by its catalog. A host component that interprets a descriptor-valued
prop as a tree must validate it with the relevant catalog.

For untrusted `data`, import replies, serialized seeds, direct
`catalog.validateTree` input and `actionFor` values, cap serialized bytes
before decoding. Where the decoder supports it, limit members and entries
before creating containers. The catalog receives decoded values and native
key enumeration can allocate a key list before the catalog checks its limit.

Each `renderTree` call binds an independent set of handlers. Rendering another
tree, rendering the same tree again or unmounting a surface leaves retained
handlers callable. Capture the host's revision or frame in each sink when
binding the handlers. Carry that identity through any queue, then compare it
with the current identity immediately before reducing, issuing a command or
reporting an error. Recheck the identity before publishing asynchronous results.
Use a fresh identity for each new lifetime, even if the source is the same.
The host should silently drop retired calls. Value validation still happens
before the action sink, so guard `onError` to drop late input errors too.

Keep prop schemas pure. A schema runs once per returned prop occurrence during
each admission. Serialized data goes through a fresh admission with its original
prop values. Validation checks parent props before descending into children.
Runtime failures and suspension can surface before final validation starts.
`formatRenderError` returns the code, category, message and available source
position. A catalog error can point to the nearest enclosing element type's
opening `<` when that element originated in the current program.
Custom schema failures identify the rejected prop with a generic explanation.
Wrap a schema in `prop.custom(schema, message)` to show a fixed message instead,
such as `"Expected a colour such as #0f766e."`. The message never includes the
rejected value.
Resolver feedback, stream errors, and React error callbacks use generic public
diagnostics for host callback failures. Keep detailed diagnostics in trusted
host code. Direct `view.render` calls still propagate exceptions thrown by
host imports unchanged.

Catalog props are required by default. Use `prop.optional(schema)` for an
optional prop, `prop.nullable(schema)` to also accept `null`, and `prop.array`,
`prop.object`, or a custom parser for structured data.
Hosts can call `catalog.propsOf(component)` for a read-only record of declared
prop kinds, optional and nullable flags, and enum values. Custom parsers report
the `custom` kind. Unknown components return `undefined`.
Hosts can call `catalog.describe()` for a lazily computed, reused, deeply frozen
plain description: `{ module, components, commands }`. Shared schemas appear as
shared objects in the output. Consumers walking the description should track
visited objects; JSON serialization expands shared paths and can grow much larger
than the schema graph. Props recursively describe
array items, object fields, action event `value` schemas and concrete admitted
command names. Actions have guest-chosen names and payloads; the host can observe
them. Custom parsers remain opaque (`custom`) and are never called to describe
schemas. `prop.custom` retains the description of its wrapped schema.

Each command reports its optional trusted `description`, recursive `payload`
shape and listed binding sites in `props` (`"Button.onCommand"`). No payload
schema means payloads are rejected; an empty shape is reported as `{}`.
A command prop without an allowlist admits all registered commands. An allowlist
naming an unregistered command fails catalog creation, including nested schemas.
Binding sites include only direct dispatch props on listed components. Nested
command schemas admit inert data, not callbacks, and are not binding sites.
Registered commands with no listed binding sites have an empty `props` array.
Handler installation is a separate host decision.

Set `unlisted: true` on a component schema to omit its entry and binding sites
from `describe()`. This is documentation only: imports, lookups and validation
still admit it. Child and ancestry policies retain their declared component names.
The description contains no registry, validators, handlers or live input data.
It is host inspection output only, not a guest import or configuration format;
no API accepts it as authority. Admission and dispatch still use the catalog's
actual rules and the normal boundary. Host descriptions are trusted text, so
review them before sharing them with an author or model.

Declare `children: true` to accept children or use
`children: { allowed: ["Item"], max: 4 }` to restrict the child types and count.
Declare `within: ["Root"]` on a component to require a named ancestor in the
returned tree. Fragments and intermediate elements preserve ancestry.
A misplaced component fails admission with `MISPLACED_COMPONENT`.
The default tree limits are 512 nodes, 32 levels, and 4096 characters per
string. The maximum configurable depth is 128. Limits apply to the whole
returned tree and count repeated occurrences independently.

- Nodes count renderable text, element descriptors and explicit fragments.
- Depth starts at one. Array items and nested prop data add levels. A descriptor's
  props record and children array start at the descriptor's level.
- Structural visits count nodes, array wrappers, ignored child values and
  traversed prop data, including checked schema output. The visit budget is
  the greater of 32 and eight times the node limit.

Use `prop.safeUrl()` on URL props for custom components such as `Link`. By
default it accepts bare paths (`docs`), dot-relative paths (`./docs`,
`../docs`), root-relative paths (`/docs`), queries (`?q=docs`), fragments
(`#docs`), and the empty destination. These forms have no scheme prefix, which
is a colon before the first `/`, `?`, or `#`. Set `relative: false` to
reject all schemeless forms.

Scheme matching is case-insensitive and defaults to `http`, `https`, `mailto`,
and `tel`. The scheme check also accepts forms without an authority, such as
`https:docs` and `https:/docs`, even with
`{ schemes: ["https"], relative: false }`. The check trims for matching and
returns the original string. It rejects destinations beginning with `//`
after trimming and any string containing a backslash or an ASCII control
character (including DEL).

Use the catalog to opt into intrinsic tags such as `span` and map them in the
React registry.
When a registry entry is a tag name such as `"span"`, the renderer passes the
admitted props straight to React DOM, so it checks them first, whatever the
catalog name. A failed check throws a `CatalogError` while rendering, so
`Ts0View` shows its fallback.

- Any prop whose value is an object or an array, such as `style`, is refused
  with `INVALID_PROP`, and so is a string `style`. To admit `style` or another structured prop, register
  a component that maps it to safe DOM props, for example with `@ts0/style`.
- URL props such as `href` and `src` take only a relative URL: no scheme and
  no leading `//`. They load without a click, so a remote URL would let the
  view send data to any site. The exception is `href` (or `xlinkHref`) on `a`
  and `area`, which also takes `http`, `https`, `mailto` and `tel`. A `<Link>`
  mapped to `"a"` cannot take a `javascript:` or `data:` URL. To show remote
  images, register a component under an uppercase name and check its URL
  with `prop.safeUrl()`.
- Other string props cannot hold a backslash, and every name followed by `(`
  must be a CSS function on an allowlist, in any letter case. The list holds
  color, math, transform, filter, shape, gradient, easing and grid
  functions, `var()` and `env()`, and the selectors that utility class names
  use, such as `nth-child()`. None of them loads a resource. `url()` is
  allowed only with a fragment, such as `url(#grad)`, which names an element
  on the page. Any other name is refused, including `image-set()`, `attr()`
  and vendor-prefixed names. A host that needs another function registers a
  component. Text props are exempt: `alt`, `label`, `placeholder`, `title`,
  `value`, `defaultValue`, `pattern`, `download`, and `aria-*` and `data-*`
  props. `className` is checked.
- Tags refuse document IDs and names, cross-element form, label, popover, list
  and ARIA references, `is`, `slot` and attribution sources. Links refuse
  the `opener` relationship. Use a host component to own these bindings.
- Validation applies the URL and CSS function rules to lowercase catalog names.
- An `attributeName` prop, which SVG animation elements such as `set` and
  `animate` use to pick the attribute they rewrite, must be a plain attribute
  name. It cannot name a URL prop, an `on*` handler, `style` or another
  forbidden prop. Validation applies the same rule to lowercase catalog names.
- `script`, `style`, `base`, `link`, `meta` and `title` cannot be registry entries in
  any letter case, because they run code or apply to the whole document. The
  renderer throws `INVALID_CATALOG_INPUT`. A component registered under one
  of those names is not affected.

A lowercase catalog component may opt into `documentProps: ["id", "htmlFor"]`
(or either prop alone) when its registry entry is a trusted React wrapper.
The prop schemas still validate values. The wrapper must namespace IDs and
label targets to its mounted guest view before passing them to React DOM;
never forward guest identifiers unchanged. This declaration exempts only those
exact props from the document-reference floor during admission. All other
intrinsic checks remain. Mapping the same admitted tree to a string tag still
refuses these props at render time. The catalog does not provide DOM scoping.

The renderer does not apply these checks to a registered function component,
which receives the admitted props and is responsible for what it renders.

JSX descriptors retain child array structure, numbers and booleans until
validation flattens child arrays, removes empty children and converts numbers to
text. JSX children that evaluate to `undefined` render as empty.
Core-only consumers can opt into the same TSX syntax with
`compile(source, { jsx: true, imports })`. Pass `catalog.imports` as the module's
JSX-only import bindings. Uppercase tags bound to strings and lowercase tags
produce descriptors. Uppercase tags bound to functions call those functions.
Fragments have type `null`. `extraImports` accepts the same function and
element-type entries as core. Use `as` for type assertions in TSX.

## Actions and commands

Guest actions are messages for a reducer, as in `useReducer`. Give a slider
`onChange: prop.action(prop.number())` in the catalog and bind it in guest TSX.

```tsx
<Slider value={state.coverage} onChange={{ type: "setCoverage" }} />
```

The host slider calls `onChange(12)`. `onAction` receives
`{ type: "setCoverage", value: 12 }`. A stateful `Ts0View` passes that action
to the guest reducer first. The guest chooses a non-empty `type` and can supply a `payload`
of bounded plain data. Absent fields are omitted. Use `prop.action()` for a
zero-argument callback such as a button wired directly to React's `onClick`.

A value-bearing callback accepts the built-in schema's input type or plain
`Data` for a custom parser. The action carries the parsed value. Each call
uses the descriptor's effective admission limits. If validation fails,
`Ts0View` or `renderTree(tree, components, { onError })` reports
`INVALID_ACTION_INPUT` to `onError`, skips dispatch and returns `false`.
Without that callback, the control call throws a `CatalogError` with the same
code. Exceptions from the reporter propagate.

Commands request host operations. With `prop.command(["approve"])` as in the
approval example, the button delivers `{ type: "approve", payload: { id: 42 } }`
to `onCommand`. The catalog declares command types and payload schemas. A
command with a payload schema always carries its validated payload, including
an empty schema or one with only optional fields. Unknown or disallowed types
fail admission with `UNKNOWN_COMMAND`.

Both kinds of handler take `{ type, payload? }` in guest TSX. Only direct
handler props become callbacks. Nested descriptors remain data. Validated nodes
expose their direct bindings in `commands` and an optional `actions` map.
The catalog drives inference for registries and dispatch. Use
`CatalogRegistry<typeof catalog>` for your registry and
`CatalogCommand<typeof catalog>` for the command union.

`onAction(action, origin)` and `onCommand(command, origin)` receive
`{ node, prop }` as their second argument in `renderTree`, `Ts0View` and
`SectionStream`, including seeded slots. `node` is the specific admitted
element that supplied the handler and `prop` is its name. The origin belongs
to the host observers. The reducer takes the state and action.

Bound callbacks return a synchronous boolean. For commands and actions without
a guest reducer, a missing sink or a sink returning literal `false` yields
`false`. Every other sink return, including a promise, yields `true`
immediately. Sink exceptions propagate. `SectionStream` uses the same dispatch
rules and throws on invalid action values.

### Replay without a DOM

Resolve the recorded control against the current admitted tree, then pass its
node, handler prop name and raw input to `actionFor(node, prop, value?)`.
The function applies the callback's parser and effective limits, then returns
the action without dispatching.

```ts
import { actionFor } from "@ts0/react"

const action = actionFor(node, "onChange", recordedValue)
const nextState = view.reducer(state, action)
```

Keep the raw input if replay needs to reapply a transforming parser. Omit the
input for a `prop.action()` handler. A supplied non-`undefined` input for that
handler, a missing action binding, an unadmitted node, or a rejected input
throws `INVALID_ACTION_INPUT`. Revalidate serialized trees before replay.
The host remains responsible for mapping stable control IDs to the current
tree and deciding which controls are available.

## Guest state

Declare `onPress: prop.action()` on the catalog's Button and forward it to
the React button's `onClick`. The guest supplies both state exports.

```tsx
export function initialState(data) {
  return { count: data.start }
}

export function reducer(state, action) {
  if (action.type === "increment") {
    return { count: state.count + 1 }
  }
  return state
}

export function View(data, state) {
  return <Button onPress={{ type: "increment" }}>{state.count}</Button>
}
```

Mount `<Ts0View view={view} data={{ start: 0 }} components={components} />`.
Each mount owns its state. Changing data preserves state. Replacing the compiled
view starts with its initializer. Stateful views and their libraries can reference only catalog
elements as host imports. Section streams and dashboard slots require stateless views.

To persist state, pass a decoded snapshot as `defaultState` and serialize the
snapshot from `onStateChange(next, action)` alongside the entry and the
library revisions named in `view.modules`. The
default applies to the first revision of the mount. State snapshots are bounded
JSON values with frozen containers. The initializer and restore can run again
under StrictMode or Suspense retries. If initialization fails, changed data
retries the initializer or the mount's original default snapshot.

`onStateChange` runs once per successful action, before `onAction` and
potentially before React displays the result. Mounting, restoring and replacing a
view emit no state-change callback. A failed reducer keeps the prior snapshot,
reports through `onError` or throws at dispatch, and still notifies `onAction`.
Each action uses the observers committed when dispatch begins. Replacing or
unmounting a stateful view retires its guest action dispatch and suppresses
its control error reports. Commands and stateless views keep the independent
handler lifetimes described for `renderTree`. If dispatch has multiple
unhandled failures, it throws an `AggregateError` in occurrence order, with
the reducer or persistence failure first. A reducer failure is handled when
`onError` returns successfully.
If rendering the next snapshot fails, the accepted state is still available.
Stateful action callbacks return `true` after a successful reduction, including
when the state is unchanged or `onAction` returns `false`. A dropped action or
a handled reducer failure returns `false`.

If the host needs to validate a candidate before publishing it,
check `view.initialState !== undefined` and use `view.initialState(data)`,
`view.reducer(state, action)`, and `view.render(data, state)` directly. Call
`view.restoreState(snapshot)` to validate and canonicalize decoded saved state
under the view's limits. The restore budget covers reading the input and
materializing the checked snapshot. Pass `undefined` as the first render
argument when you have no host data. The `StatefulTsxView` and
`StatelessTsxView` types name the two forms of the compiled handle.

`Ts0View` uses a revision hook and child component to scope restores to the
first revision of the mount. Consecutive stateless compilations share one
revision marker and perform one guest evaluation per compilation.

## UI SDK components

Register the SDK's React components directly. The catalog grants the props
and parts the guest can use.

To cancel a refused change, use `if (onChange(next) === false) details.cancel()`
in the host wrapper's SDK callback.

```tsx
import { defineCatalog, prop, type CatalogRegistry } from "@ts0/react"
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"

const text = prop.string()
const selection = prop.nullable(text)
const popoverPart = { children: true, within: ["Popover"] } as const
const tabsPart = { children: true, within: ["Tabs"] } as const
const schemas = {
  Popover: {
    children: true,
    props: { open: prop.boolean(), onOpenChange: prop.action(prop.boolean()) },
  },
  PopoverTrigger: popoverPart,
  PopoverContent: popoverPart,
  Tabs: {
    children: true,
    props: { value: selection, onValueChange: prop.action(selection) },
  },
  TabsList: tabsPart,
  TabsTab: { ...tabsPart, props: { value: text } },
  TabsPanel: { ...tabsPart, props: { value: text } },
} as const

const catalog = defineCatalog({ components: schemas })
const components = {
  Popover,
  PopoverTrigger,
  PopoverContent,
  Tabs,
  TabsList,
  TabsTab,
  TabsPanel,
} satisfies CatalogRegistry<typeof catalog>
```

Compile the following guest source with that catalog and mount it with
`<Ts0View view={view} components={components} />`.

```tsx
export const initialState = () => ({ tab: "a", details: false })

export function reducer(state, action) {
  if (action.type === "tab") {
    return { ...state, tab: action.value }
  }
  if (action.type === "details") {
    return { ...state, details: action.value }
  }
  return state
}

export function View(data, state) {
  return (
    <Tabs value={state.tab} onValueChange={{ type: "tab" }}>
      <TabsList>
        <TabsTab value="a">A</TabsTab>
        <TabsTab value="b">B</TabsTab>
      </TabsList>
      <TabsPanel value="a">
        <Popover open={state.details} onOpenChange={{ type: "details" }}>
          <PopoverTrigger>Details</PopoverTrigger>
          <PopoverContent>Body</PopoverContent>
        </Popover>
      </TabsPanel>
      <TabsPanel value="b">Panel B</TabsPanel>
    </Tabs>
  )
}
```

1. **Bind every controlled key.** Look for `<key>`, `default<Key>` and
   `on<Key>Change` in the SDK options. Declare the value prop and
   `prop.action(schema)` for the callback, then accept changes in the guest
   reducer. A guest re-render that changes the surrounding tree shape can
   remount a component and lose SDK-owned state.
2. **Grant state and layout props only.** Keep selectors, elements, functions,
   `container`, `controller` and `render` out of the catalog.
3. **Give each part its root in `within`.** Admission checks the returned
   tree before React renders the parts.

Use the SDK's public `schemaOf` in a host-side check for missing bindings.

```ts
import { schemaOf } from "@ui-sdk/core/renderer"
import { popover } from "@ui-sdk/core/popover"
import { tabs } from "@ui-sdk/core/tabs"

function unboundKeys(primitive: Parameters<typeof schemaOf>[0], props: object) {
  const { options } = schemaOf(primitive)
  return Object.keys(options).filter((key) => {
    const suffix = key.charAt(0).toUpperCase() + key.slice(1)
    const change = `on${suffix}Change`
    return (
      Object.hasOwn(options, `default${suffix}`) &&
      Object.hasOwn(options, change) &&
      !(Object.hasOwn(props, key) && Object.hasOwn(props, change))
    )
  })
}

unboundKeys(popover, schemas.Popover.props) // []
unboundKeys(tabs, schemas.Tabs.props) // []
```

## Suspense

A host import can throw a pending promise to suspend a stateless guest view.
Cache the promise while it is pending. On retry, return the cached value or
throw the cached error. A registered React component can suspend in either kind
of view.

```tsx
import { Suspense } from "react"

type Label =
  | { status: "pending"; promise: Promise<void> }
  | { status: "ready"; value: string }
  | { status: "failed"; error: unknown }

let label: Label | undefined

function readLabel() {
  if (label === undefined) {
    const promise = fetch("/api/label")
      .then((response) => {
        if (!response.ok) {
          throw new Error("Could not load the label.")
        }
        return response.text()
      })
      .then(
        (value) => {
          label = { status: "ready", value }
        },
        (error: unknown) => {
          label = { status: "failed", error }
        }
      )
    label = { status: "pending", promise }
  }
  if (label.status === "pending") {
    throw label.promise
  }
  if (label.status === "failed") {
    throw label.error
  }
  return label.value
}

const labelView = compileTsxView(
  `import { readLabel } from "host"
   export const View = () => readLabel()`,
  { catalog, extraImports: { host: { readLabel } } }
)

const labelElement = (
  <Suspense fallback="Loading…">
    <Ts0View view={labelView} components={components} fallback="Unavailable" />
  </Suspense>
)
```

`Ts0View` uses its `fallback` for render errors. The app's nearest
`Suspense` boundary supplies the loading state. `SectionStream` shows
`placeholder` while a slot waits and keeps any accepted revision visible
while evaluating a new revision. `streamTsxSections` waits before emitting
the suspended section. Both APIs keep processing other slots while a slot
waits. `resolveDashboardSlots` waits within the same generation attempt.
A guest evaluation in `Ts0View` may suspend 64 times. On the next suspension
the view uses its error fallback and reports `SUSPENSION_LIMIT` to `onError`.
React can discard hook state during an initial suspension. Before mount,
object inputs retain their budget by identity. Each compiled view also has room
for 64 unfinished scalar inputs. A further scalar mount that suspends reports
`SUSPENSION_LIMIT`. Completing an evaluation releases its entry.
Suspensions inside host React components belong to the host.

`SectionStream`, `streamTsxSections` and `resolveDashboardSlots` evaluate a
section again each time it suspends, at most 64 times per section. A section
that throws a 65th distinct thenable fails with `SUSPENSION_LIMIT`. Load the
data before rendering, or have one import return many keys at once.

### On-demand reads without blocking siblings

Throwing a promise suspends the whole `Ts0View` evaluation and is unavailable
in stateful views or `streamTsxView` preview frames. When a view needs
independent reads that do not block sibling branches, register one `Request`
component in the catalog and pass a small shared guest module (`reads`) that
wraps it in a render-function `<Query>` component.

**Shared guest module (`reads`)**

```tsx
export function queries(results) {
  return ({ query, fallback, error, children }) => {
    const entry = results[query]
    if (entry === undefined) {
      return <Request query={query}>{fallback ?? <Skeleton />}</Request>
    }
    if (entry === null) {
      return error ?? "Unavailable"
    }
    return children(entry.value)
  }
}
```

**Guest (`View.ts0.tsx`)**

```tsx
import { queries } from "reads"

export function View(results) {
  const Query = queries(results)
  return (
    <>
      <Query query="sales">{(sales) => <SalesPanel data={sales} />}</Query>
      <Query query="alerts" fallback={<AlertsSkeleton />}>
        {(alerts) => <AlertsPanel data={alerts} />}
      </Query>
    </>
  )
}
```

**Host (React + TanStack Query)**

```tsx
import { createContext, useContext, type ReactNode } from "react"
import { useQueries, useQuery } from "@tanstack/react-query"
import {
  defineCatalog,
  prop,
  renderTree,
  streamTsxView,
  Ts0View,
  type CompiledTsxView,
} from "@ts0/react"

const QUERIES = ["sales", "alerts"] as const
type QueryKey = (typeof QUERIES)[number]

async function fetchQueryData(query: QueryKey, signal?: AbortSignal) {
  const response = await fetch(`/api/${query}`, { signal })
  if (!response.ok) {
    throw new Error(`Could not load ${query}.`)
  }
  return response.json()
}

const catalogConfig = {
  components: {
    Skeleton: {},
    Request: {
      children: true,
      props: { query: prop.enum(QUERIES) },
    },
    // ...remaining UI catalog components
  },
} as const
const catalog = defineCatalog(catalogConfig)

const RequestsEnabled = createContext(false)

function Request({
  query,
  children,
}: {
  query: QueryKey
  children?: ReactNode
}) {
  const enabled = useContext(RequestsEnabled)
  useQuery({
    queryKey: [query],
    queryFn: ({ signal }) => fetchQueryData(query, signal),
    enabled,
  })
  return children
}

const components = { ...ui, Request }

function LiveView({ view }: { view: CompiledTsxView<typeof catalogConfig> }) {
  const results = useQueries({
    queries: QUERIES.map((key) => ({
      queryKey: [key],
      queryFn: ({ signal }) => fetchQueryData(key, signal),
      enabled: false,
    })),
    combine: (states) => {
      const entries: Record<string, { value: unknown } | null> = {}
      QUERIES.forEach((key, index) => {
        if (states[index].status === "success") {
          entries[key] = { value: states[index].data }
        } else if (states[index].status === "error") {
          entries[key] = null
        }
      })
      return entries
    },
  })

  return (
    <RequestsEnabled value={true}>
      <Ts0View view={view} data={results} components={components} />
    </RequestsEnabled>
  )
}

// During streaming: frames render outside RequestsEnabled (0 fetches).
// Mount <LiveView view={view} /> once the final view event arrives.
for await (const event of streamTsxView(chunks, {
  catalog,
  modules: { reads: readsSource },
  data: {},
  pending: "Skeleton",
})) {
  if (event.type === "frame") {
    setPreview(renderTree(event.tree, components))
  } else if (event.type === "view") {
    setView(event.view)
  }
}
```

Encode each result entry as `undefined` (pending), `null` (failed), or
`{ value }` (ready, preserving `0`, `false`, `""`, and `null`). Because
`<Request>` is an ordinary catalog tag and `useQueries` starts with
`enabled: false`:

- All missing siblings mount in the same commit and start in parallel without
  `<Suspense>`.
- In `streamTsxView`, preview `frame` trees render outside `RequestsEnabled`,
  so `Request` stays disabled until `<LiveView>` mounts the final `view`.
- Unlisted query names fail catalog admission before any read starts.
- Stateful views (`initialState` + `reducer`) keep their state as results
  settle under the same compiled `view`.

## Streaming

Supply an iterable or async iterable of text chunks, or a function that takes
an `AbortSignal` and returns one. Define the layout with unique,
case-sensitive slot IDs matching `[A-Za-z0-9][A-Za-z0-9_-]*`. Each live
section opens on its own line with exactly three backticks, a `tsx` or `jsx`
label (case-insensitive), and its slot ID. It closes on a line of three
backticks. Spaces and tabs may indent either line. Outside a live section, a
fence of four or more backticks hides all enclosed lines until a line of at
least as many backticks and only surrounding whitespace.

````text
```tsx summary
export const View = data => <Text>Total {data.count}</Text>
```
````

`parseTsxSections` yields each raw source once its closing fence arrives and
rejects on errors. `streamTsxSections` emits the layout first and then emits
completed sections or `section-error` events. When an error points into the
Markdown stream, `documentSpan` gives its position in that stream. A producer failure ends the
stream with one `section-error` whose `id` is the empty string and cancels
pending evaluations. Invalid framing configuration rejects before the layout
is emitted. The default source limit is 65,536 bytes per section and can be
set with `maxSectionBytes`. At normal EOF, each unseen slot emits `MISSING_SLOT`
and the stream continues until pending evaluations settle.

A repeated slot ID is a revision. Both a complete section and a framing error
for that slot supersede its pending evaluation. Events from different slots
arrive as they finish. Consumers can replace their accepted `{ view, tree }`
on a `section` event and keep it when a later revision emits `section-error`.
An accepted revision with identical source and data reuses the view and tree.

Mount `SectionStream` in a React client component to consume chunks and display
slots in layout order. Parsing captures `slots` and `maxSectionBytes` for
the current stream. The adapter renders each accepted tree directly and
re-evaluates it when the data reference or compile options change. A failed
revision leaves the accepted view mounted and reports through
`onSectionError(id, error)`. Rejected seed replacements preserve the last
admitted seed for the slot in the current stream and catalog. Set `errorFallback` to a React node or
`(id, error) => ReactNode` to display errors in slots awaiting their first
accepted tree. It defaults to `placeholder`.

Pass `signal` to cancel parsing or streaming. Raw iterators stop without
emitting missing-slot errors on cancellation. `SectionStream` also cancels
when it unmounts and calls the producer iterator's `return()` if present,
including while `next()` is pending. Both streaming APIs give producer
functions a stream-owned signal that also follows the caller's signal.
Forward it to the underlying fetch or other pending work.
An async generator can queue `return()` behind a pending `next()`, so its
transport or generator must cooperate to finish cleanup.

### One streamed view

Use `streamTsxView` when the model writes one program, such as a document
with shared components and one reducer. The chunks are the raw source, with
no fences. Ask the model to write the view before its components:

```tsx
export const View = (d) => (
  <Stack>
    <Volume d={d} />
    <Trend d={d} />
  </Stack>
)

function Volume({ d }) {
  return <Card title="Orders">{d.orders}</Card>
}

function Trend({ d }) {
  return <Card title="Trend">{d.trend}</Card>
}
```

```tsx
for await (const event of streamTsxView(chunks, {
  catalog,
  data,
  pending: "Skeleton",
  signal,
})) {
  if (event.type === "frame") {
    setPreview(renderTree(event.tree, components))
  } else if (event.type === "view") {
    setView(event.view)
  } else if (event.type === "error") {
    setError(event.error)
  }
}
```

- The stream measures the whole source with `declarationPrefixLength` every
  64 characters, or half the previous measured prefix (rounded up), whichever is longer.
  When the settled top-level declarations grow, it emits a frame of them.
  Frames depend only on the text, never on chunking or line breaks.
- A frame compiles with the catalog's inert element types only, never with
  `extraImports`, so a preview never calls the host. A frame that references
  a host import emits `frame-error`. Only the final compile may call the host.
- In a frame, a capitalized tag that resolves to nothing, including the root
  of `<UI.Part />`, renders the catalog component named by `pending`, without
  props or children. Without `pending`, that frame fails. Any other reference
  to a missing name, such as a call, fails the frame.
- A frame that fails to compile, render or validate emits `frame-error` and
  the last `frame` stays current. Binding errors such as `DUPLICATE_BINDING`
  surface this way. When the syntax can never compile, such as after a
  bidirectional control character, the stream emits one `frame-error` and
  stops measuring. A resource-limit failure also ends previews.
- At the end, the whole source compiles with the normal rules, so an unknown
  tag is an error again. The stream ends with one `view` event, carrying the
  compiled view and its tree, or one `error` event. That event is
  authoritative.
- Until the view and, in a stateful program, both `initialState` and
  `reducer` have arrived, frames stay silent instead of emitting
  `MISSING_EXPORT`. Other errors in earlier declarations still emit
  `frame-error`. The final compile still requires every export.
- A stateful frame renders with the view's initial state once both
  `initialState` and `reducer` have arrived. Write them first. Frames expose
  no view, so mount the final `view` with `Ts0View` for interaction.
- `limits.maxSourceLength` bounds the buffered source. A longer stream ends
  with `SOURCE_LIMIT`. Producer failures end with `STREAM_ERROR`, and abort
  ends the stream without a final event.

`declarationPrefixLength` and `compilePreview` from `@ts0/core/source` serve
the same purpose without React.

#### Growing snapshots

A tool-call parser that streams arguments, such as AI SDK's `useChat`, gives
the whole `source` so far on each update. `createSnapshotStream` turns those
snapshots into chunks:

```ts
const stream = createSnapshotStream()
const events = streamTsxView(stream.chunks, { catalog, data, signal })

// On each update:
if (!stream.push(input.source)) {
  // The text was replaced, not extended: start a new stream.
}
// When the tool call finishes:
stream.end()
```

- `push` queues only the appended text and returns `true`. A repeated
  snapshot queues nothing. A snapshot that does not extend the previous text,
  or any push after the stream finishes, returns `false` and queues nothing.
- `abort(reason)` fails the next read, so `streamTsxView` ends with
  `STREAM_ERROR`. Aborting `streamTsxView` ends the adapter too.

### Server-rendered slots

`SectionStream` accepts an `initialSlots` map and renders those slots during
SSR and hydration. Slots awaiting a tree render the placeholder. Pass the
resolver's `resolved` map directly on the server. Use the same input data
that produced those results. When the mount needs to reevaluate a local seed,
it compiles the source with the mount's current options.

<!-- consumer: react-ssr.tsx -->

```tsx
import { resolveDashboardSlots, serializeTree } from "@ts0/react"
import { catalog } from "./react.js"

const { slots, resolved } = await resolveDashboardSlots({
  catalog,
  slots: ["summary"],
  generate: () =>
    'export const View = () => <Button onPress={{type: "approve", payload: {id: 42}}}>Approve</Button>',
})
const initialEntries = Array.from(
  resolved,
  ([id, { tree }]) => [id, { tree: serializeTree(tree) }] as const
)

export { slots, resolved, initialEntries }
```

Render the server with `initialSlots={resolved}`. Transfer `initialEntries`
as plain data and hydrate with `initialSlots={new Map(initialEntries)}` and the
same catalog rules. `serializeTree` returns the inert descriptor from a
compiled view, preserving the inputs to custom prop parsers. The client
revalidates and renders the descriptor directly during hydration. The slot
keeps that snapshot until a streamed revision arrives. Compiled views stay
local.

Use `resolveDashboardSlots` to run a generator per slot in parallel. Each
successful widget is emitted immediately through `onEvent`. A compile or
view evaluation failure emits `widget-retry` and supplies the error as feedback
to the next attempt. Feedback messages are single-line and capped at 1,024
UTF-16 code units. Generator exceptions and exhausted attempts emit
`widget-error`. Pass an `AbortSignal` as `signal` to cancel generation. The
resolver forwards it to `generate` and settles canceled slots with `ABORTED`
without waiting for a pending generator. Late results are ignored.
The resolver defaults to two attempts per slot and returns results in layout order.
