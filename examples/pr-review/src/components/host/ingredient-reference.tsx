"use client"

import { useId, useState } from "react"
import type { PropInfo } from "@ts0/react"
import { Input } from "@/components/ui/input"
import { prCatalog } from "@/runtime/catalog"

const catalog = prCatalog.describe()
// These two leaves are implementation details of the reads module and streaming.
const internal = new Set(["Pending", "SummaryRequest"])

function propType(info: PropInfo): string {
  let type: string
  switch (info.kind) {
    case "array":
      type = `Array<${propType(info.item)}>`
      break
    case "object":
      type = `{ ${Object.entries(info.fields)
        .map(([name, value]) => field(name, value))
        .join("; ")} }`
      break
    case "enum":
      type = info.values.map((value) => JSON.stringify(value)).join(" | ")
      break
    case "action":
      type = `action · event value: ${info.value ? propType(info.value) : "none"}`
      break
    case "command":
      type = `command: ${info.commands.join(" | ") || "none"}`
      break
    case "custom":
      type = "host-validated value (type not described)"
      break
    default:
      type = info.kind
  }
  return `${type}${info.nullable ? " | null" : ""}`
}

function field(name: string, info: PropInfo): string {
  return `${name}${info.optional ? "?" : ""}: ${propType(info)}`
}

function Fields({
  props,
}: {
  readonly props: Readonly<Record<string, PropInfo>>
}) {
  const fields = Object.entries(props)
  return fields.length ? (
    <ul className="space-y-1 font-mono text-xs leading-relaxed [overflow-wrap:anywhere] text-muted-foreground">
      {fields.map(([name, info]) => (
        <li key={name}>{field(name, info)}</li>
      ))}
    </ul>
  ) : (
    <p className="text-xs leading-relaxed text-muted-foreground">
      No declared props.
    </p>
  )
}

function IngredientReference() {
  const [query, setQuery] = useState("")
  const componentsHeading = useId()
  const actionsHeading = useId()
  const search = query.trim().toLowerCase()
  const components = Object.entries(catalog.components).filter(
    ([name]) => !internal.has(name)
  )
  const matches = (value: string) => value.toLowerCase().includes(search)
  const visible = components.filter(([name, info]) =>
    matches(
      `${name} ${JSON.stringify(info)} ${Object.entries(info.props)
        .map(([key, value]) => field(key, value))
        .join(" ")}`
    )
  )
  const commands = Object.entries(catalog.commands).filter(([name, command]) =>
    matches(`${name} ${JSON.stringify(command)}`)
  )
  const actions = components
    .flatMap(([name, info]) =>
      Object.entries(info.props)
        .filter(([, prop]) => prop.kind === "action")
        .map(([key, prop]) => ({ site: `${name}.${key}`, prop }))
    )
    .filter(({ site, prop }) => matches(`${site} ${propType(prop)}`))
  return (
    <section
      className="flex min-w-0 flex-col gap-3"
      aria-label="Ingredient reference"
    >
      <div>
        <h2 className="text-sm font-semibold">Ingredients for this view</h2>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          Build a view of the current PR with these components, native tags,
          local actions and host commands.
        </p>
      </div>
      <Input
        type="search"
        aria-label="Search ingredients"
        placeholder="Search components, props, actions…"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <p className="text-xs leading-relaxed text-muted-foreground">
        Optional props use ?. Custom validators keep their host rules; this
        reference does not infer data types.
      </p>
      {!visible.length && !commands.length && !actions.length ? (
        <p role="status" className="text-xs">
          No ingredients match “{query}”.
        </p>
      ) : null}
      <h3 className="mt-2 text-xs font-semibold">View-granted host commands</h3>
      <p className="text-xs leading-relaxed text-muted-foreground">
        Bind a command with {"{ type, payload }"}. Binding sites below are
        catalog props that admit it.
      </p>
      {commands.map(([name, command]) => (
        <div key={name} className="space-y-2 rounded-md border bg-card p-3">
          <h4 className="font-mono text-xs font-medium [overflow-wrap:anywhere]">
            {name}
          </h4>
          {command.description ? (
            <p className="text-xs leading-relaxed text-muted-foreground">
              {command.description}
            </p>
          ) : null}
          <p className="text-xs leading-relaxed [overflow-wrap:anywhere] text-muted-foreground">
            Payload
          </p>
          {command.payload ? (
            <Fields props={command.payload} />
          ) : (
            <p className="text-xs leading-relaxed text-muted-foreground">
              No payload.
            </p>
          )}
          <p className="text-xs leading-relaxed [overflow-wrap:anywhere] text-muted-foreground">
            Bind on: {command.props.join(", ") || "No public binding sites"}
          </p>
        </div>
      ))}
      <h3 id={componentsHeading} className="mt-2 text-xs font-semibold">
        Components & native tags
      </h3>
      <div
        role="region"
        aria-labelledby={componentsHeading}
        tabIndex={0}
        className="max-h-[min(50dvh,24rem)] space-y-1.5 overflow-y-auto overscroll-contain rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {visible.map(([name, info]) => (
          <details key={name} className="rounded-md border bg-card px-3 py-2">
            <summary className="-mx-1 cursor-pointer rounded-sm px-1 py-1 text-xs font-medium hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              {name[0] === name[0].toLowerCase() ? `<${name}>` : name}
            </summary>
            <div className="mt-2 space-y-2 border-t pt-2">
              <Fields props={info.props} />
              <p className="text-xs leading-relaxed [overflow-wrap:anywhere] text-muted-foreground">
                {info.children.max === 0
                  ? "No children."
                  : `Children: ${info.children.allowed?.join(", ") ?? "catalog elements and text"}${info.children.max === undefined ? "" : `; maximum ${info.children.max}`}.`}
                {info.within
                  ? ` Place inside ${info.within.join(" or ")}.`
                  : ""}
              </p>
            </div>
          </details>
        ))}
      </div>
      <h3 id={actionsHeading} className="mt-2 text-xs font-semibold">
        Local actions
      </h3>
      <p className="text-xs leading-relaxed text-muted-foreground">
        Bind an action descriptor to these props. The reducer receives the
        declared event value.
      </p>
      <div
        role="region"
        aria-labelledby={actionsHeading}
        tabIndex={0}
        className="max-h-[min(50dvh,24rem)] space-y-1.5 overflow-y-auto overscroll-contain rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {actions.map(({ site, prop }) => (
          <div key={site} className="rounded-md border bg-card px-3 py-2">
            <p className="font-mono text-xs font-medium [overflow-wrap:anywhere]">
              {site}
            </p>
            <p className="mt-1 text-xs leading-relaxed [overflow-wrap:anywhere] text-muted-foreground">
              {propType(prop)}
            </p>
          </div>
        ))}
      </div>
    </section>
  )
}

export { IngredientReference }
