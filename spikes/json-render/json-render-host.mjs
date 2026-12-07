import {
  createStateStore,
  defineCatalog,
  validateSpec,
} from "@json-render/core"
import { defineRegistry, JSONUIProvider, Renderer } from "@json-render/react"
import { schema } from "@json-render/react/schema"
import { createElement } from "react"
import { number, strictObject, string } from "zod"
import { functions, incidentState } from "./incident-extensions.mjs"
import { thresholdHandlers } from "./threshold-extension.mjs"

// Share the same presentation components with the ts0 driver.
import { components } from "./ts0-host.ts"
import { thresholdComponents } from "../../site/app/compare/pages/json-render-threshold.ts"

const catalog = defineCatalog(schema, {
  components: {
    Panel: { props: strictObject({}), slots: ["default"] },
    List: { props: strictObject({}), slots: ["default"] },
    Summary: { props: strictObject({ count: number() }) },
    IncidentRow: {
      props: strictObject({
        title: string(),
        severity: number(),
        minutes: number(),
      }),
    },
    Threshold: { props: strictObject({ value: number() }) },
    Button: { props: strictObject({ label: string() }) },
  },
  actions: { raise: { params: strictObject({}) } },
})

const sharedComponents = Object.fromEntries(
  Object.entries({ ...components, ...thresholdComponents }).map(
    ([name, Component]) => [
      name,
      ({ props, children, on }) =>
        createElement(
          Component,
          {
            ...catalog.data.components[name].props.parse(props),
            ...(name === "Button" && { onPress: on("press").emit }),
          },
          children
        ),
    ]
  )
)

const { registry } = defineRegistry(catalog, {
  components: sharedComponents,
})

function admitJson(source) {
  const spec = JSON.parse(source)
  const shape = catalog.validate(spec)
  if (!shape.success) {
    throw shape.error
  }
  const structural = validateSpec(spec)
  if (!structural.valid) {
    throw new Error(JSON.stringify(structural.issues))
  }
  // The catalog parse projects out fields like state and on.
  return spec
}

function renderJson(spec, data) {
  const store = data ? undefined : createStateStore(spec.state)
  return createElement(
    JSONUIProvider,
    data
      ? { registry, initialState: incidentState(data), functions }
      : { registry, store, handlers: thresholdHandlers(store) },
    createElement(Renderer, { spec, registry })
  )
}

export { admitJson, catalog, renderJson }
