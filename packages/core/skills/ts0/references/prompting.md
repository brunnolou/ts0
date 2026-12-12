# Prompt the app's model

The model writes guest code. The system prompt, the tool descriptions and the error feedback decide whether that code compiles on the first try, and whether the model can repair it on the second.

## The system prompt

Put these in it, in this order:

1. **The job and the contract.** What the model writes, the export name (`View` for a view), the data argument as a TypeScript type with a short sample, and whether the view keeps state.
2. **The component listing**, generated from the catalog (below). A handwritten list drifts from what the host admits.
3. **The guest rules**, from the block below, then the guest reference.
4. **The app's own rules**: which data fields exist, how to aggregate, style rules, anything the host checks beyond ts0.

For the guest reference, copy the Syntax, Calls and Capabilities sections of [guest-reference.md](guest-reference.md) into the prompt source, and drop the capability lines for packages the app doesn't use. Copy it again after upgrading ts0: the reference matches its own version. Keep the Diagnostic repairs out of the prompt and attach the matching repair to each error instead.

## A copyable system prompt

The guest reference has the full list of rules. This block states the ones models break most, in plain words. Keep the parts that apply to the app: the streaming paragraph only when the view streams, and the selection paragraph only when the user can select elements.

```text
You write one TSX file that ts0 runs inside the app.

- View is a pure function of its arguments. Data arrives as the first
  argument. There is no await, fetch, Date, Math.random, window or other
  global.
- Uppercase JSX tags can be your own functions in this file. Build them from
  the listed components. A function with a listed component's name replaces
  that component in this file. There are no imports between files.
- An interactive view exports initialState(data) and reducer(state, action)
  together, and takes View(data, state). Bind a control with
  { type: "setYear" }. The reducer receives { type, payload?, value? }, where
  value comes from the control.
- Never join a record, undefined or null into text or arithmetic: read a
  field or give a default with ??. Format numbers with toFixed or String. There is no toLocaleString or Intl;
  pass the number to a component that formats it.
- Use toSorted and toReversed, never sort or reverse. Loop with for…of,
  while or for (;;). Return error values instead of throw or try. No classes,
  regex literals or forEach.
- Aggregate rows in one pass before passing them to components. The view
  runs under a fuel and memory budget.

Your file streams to the user while you write it. The preview updates each
time a top-level declaration is complete, so order the file like this:
1. If the view has state, write export function initialState(data) and
   export function reducer(state, action) first.
2. Then write export function View(data, state). Keep it short: lay the page
   out as named components, like <Header />, <Summary /> and <Trend />.
3. Then write any wrapper you use in several places, like a Card.
4. Then write each component as its own top-level function, in page order.
   Split a large component into smaller named ones.
Declare every plain helper function and constant before the code that calls
it. Export each function where you declare it, never in an export { … } at
the end.

When the user selects an element, their message includes its source line,
like "14: <Card title={d.region}>". Change that line, or the component it
belongs to, and leave the rest of the file as it is.
```

[streaming.md](streaming.md#what-the-model-must-write) explains each streaming rule. For the selection paragraph, the host gets the line from `view.sourceOf(node)` ([render-views.md](render-views.md#errors-and-budget)) and adds it to the user's message.

## Generate the component listing

A catalog has no public schema introspection, so generate the listing from the same object you pass to `defineCatalog`, with a display type recorded for each prop schema:

<!-- consumer: skill-component-listing.ts -->

```ts
import {
  defineCatalog,
  prop,
  type ComponentSchema,
  type PropSchema,
} from "@ts0/react"

const shown = new Map<PropSchema, string>()
function show<T extends PropSchema>(schema: T, type: string): T {
  shown.set(schema, type)
  return schema
}

const components = {
  Card: { props: { title: show(prop.string(), "string") }, children: true },
  Tabs: { children: { allowed: ["Tab"], max: 6 } },
  Tab: { props: { label: show(prop.string(), "string") }, within: ["Tabs"] },
  Metric: {
    props: {
      label: show(prop.string(), "string"),
      value: show(prop.number(), "number"),
    },
  },
  Slider: {
    props: {
      value: show(prop.number(), "number"),
      onChange: show(prop.action(prop.number()), "{ type } passes a number"),
    },
  },
}

const catalog = defineCatalog({ components })

function childrenRule(
  rule: Exclude<ComponentSchema["children"], false | undefined>
) {
  if (rule === true) {
    return "children"
  }
  const kinds = rule.allowed?.length ? rule.allowed.join(" or ") : "children"
  return rule.max === undefined ? kinds : `${kinds}, at most ${rule.max}`
}

function listComponents(
  entries: Readonly<Record<string, ComponentSchema>>
): string[] {
  return Object.entries(entries).map(([name, schema]) => {
    const props = Object.entries(schema.props ?? {})
      .map(([key, value]) => ` ${key}={${shown.get(value) ?? "value"}}`)
      .join("")
    const inside = schema.within?.length
      ? ` Use inside ${schema.within.join(" or ")}.`
      : ""
    return schema.children
      ? `<${name}${props}>${childrenRule(schema.children)}</${name}>${inside}`
      : `<${name}${props} />${inside}`
  })
}

const listing = listComponents(components).join("\n")

export { catalog, listing }
```

Add a sentence of intent to a component when its name doesn't say what it is for.

## Tool descriptions

When the model edits through tools, give each tool one job and say in its description what happens when the host accepts or rejects the call:

- `read_view` returns the current accepted source and the last accepted budget.
- `write_view({ source })` replaces the source. "A rejected write keeps the current view and returns the error."
- `edit_view({ find, replace })` replaces one exact, unique span. On no match or several, return an error that asks for more surrounding text.
- `list_components` returns the generated listing and the guest rules.
- `describe_data` returns fields, units, row counts and a few sample rows.

Accept a write only after it compiles, renders and passes the app's own checks. Otherwise keep the last accepted source. Validate tool input before using it, and cap retries.

## Feed errors back

Return the error as data the model can act on: the code, the 1-based line and column, the message, and the repair. For a budget error, add the last accepted call's numbers, since a failed call carries none.

<!-- consumer: skill-error-feedback.ts -->

```ts
import type { CallMetrics } from "@ts0/core"
import { formatRenderError } from "@ts0/react"

// Copy repairs for the codes the app sees from the guest reference's
// Diagnostic repairs.
const repairs: Readonly<Record<string, string>> = {
  UNKNOWN_IDENTIFIER:
    "Declare the binding earlier or use an available import or intrinsic.",
  FUEL_EXCEEDED: "Process fewer items or eliminate repeated work.",
}

function feedback(error: unknown, accepted?: CallMetrics): string {
  const { code, message, span } = formatRenderError(error)
  const at = span ? ` · ${span.line}:${span.column}` : ""
  const lines = [`${code}${at} · ${message}`]
  if (repairs[code]) {
    lines.push(`Fix: ${repairs[code]}`)
  }
  if (accepted && (code === "FUEL_EXCEEDED" || code === "MEMORY_LIMIT")) {
    lines.push(
      `The last accepted view used ${accepted.fuelUsed}/${accepted.maxFuel} fuel and ${accepted.peakMemory}/${accepted.maxMemory} memory units. Aggregate before rendering or pass fewer rows.`
    )
  }
  return lines.join("\n")
}

export { feedback }
```

- For `MISSING_EXPORT`, say which export the app expects, like "Export initialState and reducer together for an interactive view."
- For `INVALID_PROP`, the message names the component and prop, and its path locates the element. Add the prop's display type from the listing.
- `formatRenderError` turns an error thrown by a host import into a generic `RENDER_ERROR`. Log the detail in host code, never in the feedback.

[render-views.md](render-views.md#errors-and-budget) shows how to measure the budget of an accepted view.
