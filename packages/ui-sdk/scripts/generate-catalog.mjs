import { writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { format, resolveConfig } from "prettier"
import ts from "typescript"
import { publicDeclarations } from "./catalog-inventory.mjs"
import {
  ancestry,
  childOverrides,
  excludedEntries,
  families,
  leafParts,
  partOverrides,
} from "./catalog-metadata.mjs"
import {
  admitsChildren,
  commonProps,
  propShape,
  schemaSource,
} from "./catalog-schema.mjs"

const catalogPath = resolve(import.meta.dirname, "../src/catalog-generated.ts")
const words = (value) => value?.split(" ") ?? []
const compare = ([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)

const parentsByPart = new Map(
  Object.entries(ancestry).flatMap(([parents, parts]) =>
    words(parts).map((part) => [part, words(parents)])
  )
)

function requireParity(label, actual, expected) {
  const unknown = [...actual].filter((name) => !expected.has(name))
  const missing = [...expected].filter((name) => !actual.has(name))
  if (unknown.length || missing.length) {
    throw new Error(
      [
        label,
        ...unknown.map((name) => `Untracked: ${name}`),
        ...missing.map((name) => `Missing: ${name}`),
      ].join("\n")
    )
  }
}

async function generateCatalog() {
  const excluded = new Set(
    Object.keys(excludedEntries).map((name) => `./${name}`)
  )
  const { checker, entries, values, version } = publicDeclarations(
    "@ui-sdk/react",
    new Set(["./package.json"])
  )
  requireParity(
    "@ui-sdk/react public entries",
    entries,
    new Set([...excluded, ...Object.keys(families).map((name) => `./${name}`)])
  )

  const components = new Map()
  const recursive = new Map()
  const imports = []
  const aliases = []
  let excludedParts = 0
  let helpers = 0
  let excludedValues = 0
  let familyCount = 0
  for (const [entry, symbols] of values) {
    const name = entry.slice(2)
    if (excluded.has(entry)) {
      const expected = words(excludedEntries[name].exports)
      requireParity(
        `@ui-sdk/react/${name} utility exports`,
        new Set(symbols.keys()),
        new Set(expected)
      )
      excludedValues += expected.length
      continue
    }
    familyCount++
    const family = families[entry.slice(2)]
    const parts = words(family.parts)
    const utilities = words(family.helpers)
    const reexports = words(family.aliases)
    const exclusions = Object.keys(family.excluded ?? {})
    requireParity(
      `@ui-sdk/react/${entry.slice(2)} runtime exports`,
      new Set(symbols.keys()),
      new Set([...parts, ...utilities, ...reexports, ...exclusions])
    )
    excludedParts += exclusions.length
    helpers += utilities.length
    imports.push(
      `import { ${parts.join(", ")} } from "@ui-sdk/react/${entry.slice(2)}"`
    )
    for (const name of reexports) {
      aliases.push([entry, name, symbols.get(name)])
    }
    for (const name of parts) {
      if (components.has(name)) {
        throw new Error(`The catalog name ${name} is already in use.`)
      }
      components.set(name, symbols.get(name))
    }
  }
  for (const [entry, name, symbol] of aliases) {
    if (components.get(name) !== symbol) {
      throw new Error(
        `@ui-sdk/react/${entry.slice(2)} no longer re-exports the catalog component ${name}.`
      )
    }
  }
  for (const name of [
    ...parentsByPart.keys(),
    ...leafParts,
    ...Object.keys(partOverrides),
    ...Object.keys(childOverrides),
  ]) {
    if (!components.has(name)) {
      throw new Error(`Metadata names unknown component ${name}.`)
    }
  }

  const parts = []
  const uses = new Map()
  for (const [name, component] of [...components].sort(compare)) {
    const [signature, ...overloads] = checker
      .getTypeOfSymbol(component)
      .getCallSignatures()
    if (
      !signature ||
      overloads.length ||
      !/\b(?:Element|ReactElement|ReactNode)\b/.test(
        checker.typeToString(signature.getReturnType())
      )
    ) {
      throw new Error(`${name} must have one React component signature.`)
    }
    const parameter = signature.parameters[0]
    const properties = parameter
      ? checker.getPropertiesOfType(checker.getTypeOfSymbol(parameter))
      : []
    const overrides = partOverrides[name] ?? {}
    for (const key of Object.keys(overrides)) {
      if (!properties.some((symbol) => symbol.name === key)) {
        throw new Error(`${name} override refers to unknown prop ${key}.`)
      }
    }
    const props = []
    const control = properties.some(({ name }) => name === "placeholder")
    for (const symbol of properties) {
      const key = symbol.name
      const optional = Boolean(symbol.flags & ts.SymbolFlags.Optional)
      const shape = Object.hasOwn(overrides, key)
        ? undefined
        : propShape(symbol, checker, recursive, control)
      const inferred = shape && schemaSource(shape)
      const schema = Object.hasOwn(overrides, key)
        ? overrides[key]
        : inferred && (optional ? `prop.optional(${inferred})` : inferred)
      if (schema) {
        const use = uses.get(schema) ?? { count: 0, key }
        use.count++
        uses.set(schema, use)
        props.push([key, schema])
      } else if (!optional && key !== "children") {
        throw new Error(
          `${name} needs a supported schema for required prop ${key} (${checker.typeToString(checker.getTypeOfSymbol(symbol))}).`
        )
      }
    }
    const within = parentsByPart.get(name)
    if (within?.some((parent) => !components.has(parent))) {
      throw new Error(`${name} has an unknown ancestor in its metadata.`)
    }
    const children =
      childOverrides[name] ??
      (!leafParts.has(name) &&
        admitsChildren(
          properties.find((symbol) => symbol.name === "children"),
          checker
        ))
    const componentType = signature.typeParameters?.[1]
    const componentSource =
      componentType?.symbol?.name === "Multiple"
        ? `${name}<string, boolean>`
        : name
    parts.push({
      name,
      componentSource,
      props: props.sort(compare),
      within,
      children,
    })
  }

  const shared = new Map(
    [
      ["prop.optional(prop.string())", "text"],
      ["prop.optional(prop.number())", "number"],
      ["prop.optional(prop.boolean())", "flag"],
      ["prop.optional(prop.array(prop.string()))", "strings"],
      ['prop.optional(prop.enum(["ltr","rtl","auto"]))', "direction"],
    ].filter(([schema]) => uses.has(schema))
  )
  for (const [schema, { key, count }] of uses) {
    if (count < 4 || shared.has(schema)) {
      continue
    }
    const stem = `${key}Schema`
    let name = stem
    for (let suffix = 2; [...shared.values()].includes(name); suffix++) {
      name = stem + suffix
    }
    shared.set(schema, name)
  }
  const common = new Map(
    commonProps.map((key) => [key, key === "dir" ? "direction" : "text"])
  )
  const declarations = [...recursive.values()].map(
    ({ name, record }) =>
      `const ${name}: (value: unknown) => unknown = ${schemaSource(record, true)}`
  )
  const body = [
    ...declarations,
    ...Array.from(shared, ([schema, name]) => `const ${name} = ${schema}`),
    `const common = {${[...common].map(([key, schema]) => `${JSON.stringify(key)}: ${schema}`).join(",")}}`,
    "const catalogParts = {",
    ...parts.map(({ name, componentSource, props, within, children }) => {
      const fields = new Map(
        props.map(([key, schema]) => [key, shared.get(schema) ?? schema])
      )
      const options = [`children: ${children}`]
      if (within) {
        options.push(`within: ${JSON.stringify(within)}`)
      }
      const hasCommon = [...common].every(
        ([key, schema]) => fields.get(key) === schema
      )
      if (hasCommon) {
        for (const key of common.keys()) {
          fields.delete(key)
        }
      }
      if (fields.size || hasCommon) {
        const entries = Array.from(
          fields,
          ([key, schema]) => `${JSON.stringify(key)}: ${schema}`
        )
        if (hasCommon) {
          entries.unshift("...common")
        }
        options.push(
          `props: ${fields.size ? `{${entries.join(",")}}` : "common"}`
        )
      }
      return `${name}: part(${componentSource}, {${options.join(",")}}),`
    }),
    "}",
    "export { catalogParts }",
  ].join("\n")
  const helpersUsed = [
    "arrayOf",
    "inputType",
    "integer",
    "literal",
    "oneOf",
    "part",
    "recordOf",
    "sliderValue",
    "tuple",
  ].filter((name) => new RegExp(`\\b${name}\\b`).test(body))
  const output = [
    `// Generated from @ui-sdk/react ${version}. Run pnpm --filter @ts0/ui-sdk generate:catalog.`,
    'import { prop } from "@ts0/react"',
    ...imports,
    `import { ${helpersUsed.join(", ")} } from "./catalog-part.js"`,
    body,
  ].join("\n")
  const code = await format(output, {
    ...(await resolveConfig(catalogPath)),
    filepath: catalogPath,
  })
  return {
    code,
    version,
    families: familyCount,
    parts: parts.length,
    aliases: aliases.length,
    excludedEntries: excluded.size,
    excludedParts,
    helpers,
    excludedValues,
  }
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const { code } = await generateCatalog()
  writeFileSync(catalogPath, code)
}

export { catalogPath, generateCatalog, requireParity }
