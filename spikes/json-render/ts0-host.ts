import { compileTsxView, defineCatalog, prop, renderTree } from "@ts0/react"
import type { Arg } from "@ts0/core"
import { createElement, type ReactNode } from "react"

const catalog = defineCatalog({
  components: {
    Panel: { children: true },
    List: { children: true },
    Summary: { props: { count: prop.number() } },
    IncidentRow: {
      props: {
        title: prop.string(),
        severity: prop.number(),
        minutes: prop.number(),
      },
    },
  },
})

const components = {
  Panel: ({ children }: { children?: ReactNode }) =>
    createElement("section", null, children),
  List: ({ children }: { children?: ReactNode }) =>
    createElement("ul", null, children),
  Summary: ({ count }: { count: number }) =>
    createElement("p", null, `${count} open`),
  IncidentRow: ({
    title,
    severity,
    minutes,
  }: {
    title: string
    severity: number
    minutes: number
  }) =>
    createElement(
      "li",
      null,
      `${title} · severity ${severity} · ${minutes} min`
    ),
}

function renderIncidents(source: string, data: Arg) {
  const view = compileTsxView(source, { catalog })
  if (view.reducer !== undefined) {
    throw new Error("Expected a stateless incident view.")
  }
  return renderTree(view.render(data), components)
}

export { catalog, components, renderIncidents }
