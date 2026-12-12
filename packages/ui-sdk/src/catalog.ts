import {
  defineCatalog,
  type CatalogConfig,
  type CommandSpec,
  type ComponentSchema,
  type PropShape,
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
    const added = options.extendProps?.[name]
    schemas[name] =
      added === undefined
        ? selected.schema
        : extend(name, selected.schema, added)
    components[name] = options.components?.[name] ?? selected.component
  }
  for (const name of Object.keys(options.extendProps ?? {})) {
    if (!Object.hasOwn(schemas, name)) {
      throw new TypeError(`Cannot extend props of inactive part "${name}".`)
    }
  }
  for (const [name, { schema, component }] of Object.entries(
    options.extra ?? {}
  )) {
    if (Object.hasOwn(schemas, name)) {
      throw new TypeError(
        `Extra component "${name}" collides with a UI SDK part.`
      )
    }
    const { props, within, children, documentProps } = schema
    schemas[name] = {
      documentProps: documentProps && [...documentProps],
      props: props && { ...props },
      within: within && [...within],
      children:
        children && typeof children === "object"
          ? { ...children, allowed: children.allowed && [...children.allowed] }
          : children,
    }
    components[name] = component
  }

  const { module, commands, treeLimits } = options
  const config: CatalogConfig = {
    components: schemas,
    ...(module !== undefined && { module }),
    ...(commands !== undefined && { commands: copyCommands(commands) }),
    ...(treeLimits !== undefined && { limits: { ...treeLimits } }),
  }
  const registry: ReactRegistry = Object.freeze(components)
  const behaviors = Object.freeze([
    ...new Set(options.behaviors ?? defaultBehaviors),
  ])
  return { config, components: registry, behaviors }
}

function extend(
  name: string,
  schema: ComponentSchema,
  added: PropShape
): ComponentSchema {
  const props = schema.props ?? {}
  for (const key of Object.keys(added)) {
    if (Object.hasOwn(props, key)) {
      throw new TypeError(`Extended prop "${key}" collides on part "${name}".`)
    }
  }
  return { ...schema, props: { ...props, ...added } }
}

function copyCommands(commands: Readonly<Record<string, CommandSpec>>) {
  const copy: Record<string, CommandSpec> = Object.create(null)
  for (const [name, { payload }] of Object.entries(commands)) {
    copy[name] = payload === undefined ? {} : { payload: { ...payload } }
  }
  return copy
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
