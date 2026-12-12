import { semanticHtmlVoidTags } from "./semantic-html.js"
import { Ts0Error } from "@ts0/core"
import {
  compileTsxView,
  defineCatalog,
  prop,
  type Catalog,
  type CompiledTsxView,
  type CompileTsxOptions,
  type ComponentSchema,
  type PropSchema,
  type ReactRegistry,
} from "@ts0/react"
import { compileGuestPrimitive } from "./bridge.js"
import type { CompiledGuestPrimitive } from "./bridge.js"
import {
  createUiSdkCatalogConfig,
  resolveUiSdkCatalog,
  type UiSdkCatalog,
} from "./catalog.js"
import type { UiSdkCatalogOptions } from "./types.js"
import { guestSdkModule, guestSdkSource } from "./guest-sdk.js"
import { inspectRegistrations, point } from "./view-source.js"
import type { Registration } from "./view-source.js"

type CompileUiSdkViewOptions = UiSdkCatalogOptions &
  Pick<
    CompileTsxOptions,
    "exportName" | "limits" | "jsxCallSites" | "autoImport" | "modules"
  > & {
    readonly moduleName?: string
    readonly ui?: UiSdkCatalog
  }

type CompiledUiSdkView = {
  readonly view: CompiledTsxView
  readonly components: ReactRegistry
  readonly primitives: Readonly<Record<string, CompiledGuestPrimitive>>
  readonly catalog: Catalog
}

const partsModule = "@ts0/ui-sdk/view-parts"
const maxSourceScan = 262_144
const propKinds = {
  string: prop.string,
  number: prop.number,
  boolean: prop.boolean,
  list: () => prop.array(prop.string()),
}

function generatedSource(
  source: string,
  registrations: readonly Registration[],
  partExports: readonly string[]
) {
  const used = new Set(source.match(/\$ts0p\d+/g) ?? [])
  let next = 0
  function name(): string {
    let candidate: string
    do {
      candidate = `$ts0p${next++}`
    } while (used.has(candidate))
    return candidate
  }

  const body: string[] = []
  const suffix: string[] = []
  let previous = 0
  for (const [index, { factory, offset, end }] of registrations.entries()) {
    const imported = name()
    const bind = name()
    const argument = name()
    const call = `${bind}(${factory})`
    const original = source.slice(offset, end)
    // Keep every original line and column after a lowered call.
    const padded = original.replace(/[^\r\n\u2028\u2029]/g, " ")
    const lineBreak = padded.search(/[\r\n\u2028\u2029]/)
    const width = lineBreak < 0 ? padded.length : lineBreak
    body.push(
      source.slice(previous, offset),
      call,
      padded.slice(Math.min(call.length, width))
    )
    previous = end
    suffix.push(
      `import { ${partExports[index]} as ${imported} } from ${JSON.stringify(partsModule)}`,
      `function ${bind}(${argument}) { return ${argument} === ${factory} ? ${imported}() : {} }`
    )
  }
  return body.join("") + source.slice(previous) + "\n" + suffix.join("\n")
}

function schemasFor(bridge: CompiledGuestPrimitive, slot: string) {
  const { controlled, options, slots } = bridge.metadata
  const props: Record<string, PropSchema> = Object.create(null)
  props.className = prop.optional(prop.string())
  if (slot === "root") {
    for (const [name, kind] of Object.entries(options)) {
      if (kind !== "callback") {
        props[name] = prop.optional(propKinds[kind]())
      }
    }
    for (const key of controlled) {
      const callback = `on${key[0]!.toUpperCase()}${key.slice(1)}Change`
      const kind = options[key]
      if (options[callback] === "callback" && kind && kind !== "callback") {
        props[callback] = prop.optional(prop.action(propKinds[kind]()))
      }
    }
  }
  for (const [name, kind] of Object.entries(slots[slot]!.props)) {
    if (
      slot === "root" &&
      Object.hasOwn(options, name) &&
      options[name] !== kind
    ) {
      throw new TypeError(`Conflicting guest root prop "${name}".`)
    }
    props[name] = propKinds[kind]()
  }
  return props
}

function compileView(
  source: string,
  options: CompileUiSdkViewOptions = {}
): CompiledUiSdkView {
  const {
    exportName,
    moduleName = "guest-view",
    limits,
    modules,
    autoImport,
    jsxCallSites,
    ui,
  } = options
  if (
    ui !== undefined &&
    (options.allow !== undefined ||
      options.components !== undefined ||
      options.behaviors !== undefined ||
      options.extra !== undefined ||
      options.extendProps !== undefined ||
      options.commands !== undefined ||
      options.treeLimits !== undefined ||
      options.module !== undefined)
  ) {
    throw new Ts0Error(
      "INVALID_INPUT",
      "ui cannot be combined with allow, components, behaviors, extra, extendProps, commands, treeLimits, or module."
    )
  }
  const builtins =
    ui === undefined
      ? createUiSdkCatalogConfig(options)
      : resolveUiSdkCatalog(ui)
  if (builtins === undefined) {
    throw new Ts0Error(
      "INVALID_INPUT",
      "ui must be created by createUiSdkCatalog()."
    )
  }
  const primitives: Record<string, CompiledGuestPrimitive> = Object.create(null)
  const hasGuest =
    typeof source === "string" &&
    source.length <= maxSourceScan &&
    source.includes(guestSdkModule)
  const registrations =
    hasGuest && source.includes("createParts")
      ? inspectRegistrations(source, limits)
      : []
  if (hasGuest && Object.hasOwn(modules ?? {}, guestSdkModule)) {
    throw new Ts0Error(
      "INVALID_INPUT",
      `Guest module name collision "${guestSdkModule}".`
    )
  }
  const compileOptions = {
    exportName,
    limits,
    modules: hasGuest
      ? { ...modules, [guestSdkModule]: guestSdkSource }
      : modules,
    autoImport,
    jsxCallSites,
  }
  if (registrations.length === 0) {
    const catalog = ui?.catalog ?? defineCatalog(builtins.config)
    return {
      view: compileTsxView(source, { ...compileOptions, catalog }),
      components: builtins.components,
      primitives: Object.freeze(primitives),
      catalog,
    }
  }
  const catalogModule = builtins.config.module ?? "@ui"
  const collision = [guestSdkModule, partsModule, catalogModule].includes(
    moduleName
  )
    ? moduleName
    : [partsModule, moduleName].find((name) =>
        Object.hasOwn(modules ?? {}, name)
      )
  if (collision !== undefined) {
    throw new Ts0Error(
      "INVALID_INPUT",
      `Guest module name collision "${collision}".`
    )
  }

  const components = { ...builtins.components }
  const schemas: Record<string, ComponentSchema> = {
    ...builtins.config.components,
  }
  const builtinImports = Object.fromEntries(
    Object.keys(schemas).map((name) => [name, name])
  )
  const implicitImports =
    autoImport === false
      ? undefined
      : {
          [catalogModule]: Object.keys(schemas).filter((name) =>
            /^[A-Z]/.test(name)
          ),
        }
  const exports: string[] = []
  const wrappers: string[] = []
  const componentNames: string[] = []
  for (const { alias, factory, tags, offset } of registrations) {
    if (Object.hasOwn(primitives, alias)) {
      throw new Ts0Error(
        "INVALID_INPUT",
        `Duplicate guest parts namespace "${alias}".`,
        point(source, offset)
      )
    }
    for (const slot of Object.keys(tags)) {
      const component = `${alias}$${partName(slot)}`
      if (Object.hasOwn(schemas, component)) {
        throw new Ts0Error(
          "INVALID_INPUT",
          `Guest part collides with "${component}".`,
          point(source, offset)
        )
      }
    }

    const bridge = compileGuestPrimitive(source, {
      exportName: factory,
      moduleName,
      tags,
      limits,
      modules,
      imports: { [catalogModule]: builtinImports },
      implicitImports,
      jsx: true,
      behaviors: builtins.behaviors,
    })
    primitives[alias] = bridge
    const entries: string[] = []
    for (const slot of Object.keys(tags)) {
      const part = partName(slot)
      const component = `${alias}$${part}`
      const renderer = bridge.parts[part]
      if (!renderer) {
        throw new TypeError(`No guest renderer for "${component}".`)
      }
      components[component] = renderer
      schemas[component] = {
        props: schemasFor(bridge, slot),
        children: !semanticHtmlVoidTags.includes(tags[slot]!),
        ...(slot === "root" ? {} : { within: [`${alias}$Root`] }),
      }
      entries.push(
        `${part}: ({ children, ...props }) => <${component} {...props}>{children}</${component}>`
      )
      componentNames.push(component)
    }
    const name = `parts${exports.length}`
    exports.push(name)
    wrappers.push(`export const ${name} = () => ({ ${entries.join(", ")} })`)
  }

  const catalog = defineCatalog({ ...builtins.config, components: schemas })
  const guestModules = {
    ...modules,
    [guestSdkModule]: guestSdkSource,
    [partsModule]:
      `import { ${componentNames.join(", ")} } from ${JSON.stringify(catalogModule)}\n` +
      wrappers.join("\n"),
  }
  const translated = generatedSource(source, registrations, exports)
  return {
    view: compileTsxView(translated, {
      ...compileOptions,
      jsxCallSites: jsxCallSites ?? true,
      modules: guestModules,
      catalog,
    }),
    components: Object.freeze(components),
    primitives: Object.freeze(primitives),
    catalog,
  }
}

function compileUiSdkView(
  source: string,
  options?: CompileUiSdkViewOptions
): CompiledUiSdkView {
  try {
    return compileView(source, options)
  } catch (error) {
    if (
      options?.moduleName !== undefined &&
      error instanceof Ts0Error &&
      error.span !== undefined &&
      error.span.module === undefined
    ) {
      throw new Ts0Error(
        error.code,
        error.message,
        { ...error.span, module: options.moduleName },
        error.phase
      )
    }
    throw error
  }
}

function partName(slot: string): string {
  return slot
    .split("-")
    .map((word) => word[0]!.toUpperCase() + word.slice(1))
    .join("")
}

export { compileUiSdkView }
export type { CompiledUiSdkView, CompileUiSdkViewOptions }
