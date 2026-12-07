import { A2uiSurface, createComponentImplementation } from "@a2ui/react"
import { MessageProcessor } from "@a2ui/web_core"
import { createElement, Fragment } from "react"
import { components } from "../json-render/ts0-host.ts"
import { thresholdComponents } from "../../site/app/compare/pages/json-render-threshold.ts"
import { catalogs } from "./catalogs.mjs"
import { listData } from "./filtered-list-logic.mjs"
import { updatePolicy } from "./stateful-control-logic.mjs"

const ui = { ...components, ...thresholdComponents }
const surfaces = Object.fromEntries(
  Object.entries(catalogs).map(([key, catalog]) => [
    key,
    catalog.withEntries(
      [...catalog.components.values()].map((api) =>
        createComponentImplementation(
          api,
          ({ props: { children, ...props }, buildChild }) =>
            createElement(
              ui[api.name],
              props,
              children?.map((child) =>
                typeof child === "string"
                  ? createElement(Fragment, { key: child }, buildChild(child))
                  : createElement(
                      Fragment,
                      { key: child.basePath },
                      buildChild(child.id, child.basePath)
                    )
              )
            )
        )
      ),
      [...catalog.functions.values()]
    ),
  ])
)

function admitA2ui(source, example) {
  const processor = new MessageProcessor([surfaces[example]])
  processor.processMessages(JSON.parse(source))
  const surface = processor.model.surfacesMap.get("widget")
  if (!surface) {
    throw new Error("Missing widget surface")
  }
  return surface
}

function renderA2ui(surface, data) {
  if (data) {
    surface.dataModel.set("/", listData(data))
  } else {
    surface.onAction.subscribe((action) =>
      updatePolicy(action, surface.dataModel)
    )
  }
  return createElement(A2uiSurface, { surface })
}

export { admitA2ui, renderA2ui }
