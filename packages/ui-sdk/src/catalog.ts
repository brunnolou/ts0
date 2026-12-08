import {
  defineCatalog,
  type CatalogConfig,
  type ComponentSchema,
  type ReactRegistry,
} from "@ts0/react"
import type { ComponentType } from "react"
import { catalogParts } from "./catalog-generated.js"
import { defaultBehaviors, type UiSdkCatalogOptions } from "./types.js"

type UiSdkComponentName = keyof typeof catalogParts

function createUiSdkCatalogConfig(options: UiSdkCatalogOptions = {}) {
  const allow = options.allow && new Set(options.allow)
  const schemas: Record<string, ComponentSchema> = Object.create(null)
  const components: Record<string, ComponentType<any>> = Object.create(null)
  for (const name of Object.keys(catalogParts) as UiSdkComponentName[]) {
    if (allow !== undefined && !allow.has(name)) {
      continue
    }
    const selected = catalogParts[name]
    schemas[name] = selected.schema
    components[name] = options.components?.[name] ?? selected.component
  }
  for (const [name, { schema, component }] of Object.entries(
    options.extra ?? {}
  )) {
    if (Object.hasOwn(catalogParts, name)) {
      throw new TypeError(
        `Extra component "${name}" collides with a UI SDK part.`
      )
    }
    const { props, within, children } = schema
    schemas[name] = {
      props: props && { ...props },
      within: within && [...within],
      children:
        children && typeof children === "object"
          ? { ...children, allowed: children.allowed && [...children.allowed] }
          : children,
    }
    components[name] = component
  }

  const config: CatalogConfig = { components: schemas }
  const registry: ReactRegistry = Object.freeze(components)
  const behaviors = Object.freeze([
    ...new Set(options.behaviors ?? defaultBehaviors),
  ])
  return { config, components: registry, behaviors }
}

function createUiSdkCatalog(options?: UiSdkCatalogOptions) {
  const resolved = createUiSdkCatalogConfig(options)
  const { config, components, behaviors } = resolved
  const ui = Object.freeze({
    catalog: defineCatalog(config),
    components,
    behaviors,
  })
  catalogs.set(ui, resolved)
  return ui
}

type UiSdkCatalog = ReturnType<typeof createUiSdkCatalog>
const catalogs = new WeakMap<
  UiSdkCatalog,
  ReturnType<typeof createUiSdkCatalogConfig>
>()

function resolveUiSdkCatalog(ui: UiSdkCatalog) {
  return catalogs.get(ui)
}

export { createUiSdkCatalog, createUiSdkCatalogConfig, resolveUiSdkCatalog }
export type { UiSdkCatalog, UiSdkComponentName }
