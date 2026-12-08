import { readFileSync } from "node:fs"
import ts from "typescript"
import {
  catalogPath,
  generateCatalog,
  requireParity,
} from "../packages/ui-sdk/scripts/generate-catalog.mjs"
import { publicDeclarations } from "../packages/ui-sdk/scripts/catalog-inventory.mjs"
import {
  supportedBehaviors,
  unbridgedBehaviors,
} from "../packages/ui-sdk/scripts/catalog-metadata.mjs"
import { defaultBehaviors } from "../packages/ui-sdk/src/types.ts"

function usesContext(node, checker) {
  if (ts.isTypeReferenceNode(node)) {
    const symbol = checker.getSymbolAtLocation(node.typeName)
    const target =
      symbol?.flags & ts.SymbolFlags.Alias
        ? checker.getAliasedSymbol(symbol)
        : symbol
    if (target?.name === "PrimitiveContext") {
      return true
    }
  }
  return ts.forEachChild(node, (child) => usesContext(child, checker))
}

function checkBehaviors() {
  const { checker, values } = publicDeclarations(
    "@ui-sdk/core",
    new Set(["./package.json", "./renderer", "./testing", "./web.css"])
  )
  const factories = new Set()
  for (const symbols of values.values()) {
    for (const [name, symbol] of symbols) {
      if (!/^create[A-Z]/.test(name)) {
        continue
      }
      const signatures = checker.getTypeOfSymbol(symbol).getCallSignatures()
      if (
        signatures.some(({ parameters: [parameter] }) => {
          const first = parameter?.valueDeclaration
          return (
            first &&
            (/^(?:ctx|context|primitiveContext)$/.test(parameter.name) ||
              (first.type && usesContext(first.type, checker)))
          )
        })
      ) {
        factories.add(name)
      }
    }
  }
  requireParity(
    "@ui-sdk/core public behavior factories",
    factories,
    new Set([
      ...Object.keys(supportedBehaviors),
      ...Object.keys(unbridgedBehaviors),
    ])
  )
  requireParity(
    "@ts0/ui-sdk guest behavior grants",
    new Set(defaultBehaviors),
    new Set(Object.values(supportedBehaviors))
  )
  for (const [factory, behavior] of Object.entries(supportedBehaviors)) {
    const path = new URL(
      `../packages/ui-sdk/src/behaviors/${behavior}.ts`,
      import.meta.url
    )
    const source = ts.createSourceFile(
      path.pathname,
      readFileSync(path, "utf8"),
      ts.ScriptTarget.Latest
    )
    const importsFactory = source.statements.some(
      (statement) =>
        ts.isImportDeclaration(statement) &&
        statement.moduleSpecifier.text === "@ui-sdk/core" &&
        !statement.importClause?.isTypeOnly &&
        statement.importClause?.namedBindings &&
        ts.isNamedImports(statement.importClause.namedBindings) &&
        statement.importClause.namedBindings.elements.some(
          (item) =>
            !item.isTypeOnly &&
            (item.propertyName ?? item.name).text === factory
        )
    )
    if (!importsFactory) {
      throw new Error(`${behavior} must import its tracked factory ${factory}.`)
    }
  }
  return factories.size
}

try {
  const {
    code,
    version,
    families,
    parts,
    aliases,
    excludedEntries,
    excludedParts,
    helpers,
    excludedValues,
  } = await generateCatalog()
  if (readFileSync(catalogPath, "utf8") !== code) {
    throw new Error(
      "The generated UI SDK catalog is stale. Run pnpm --filter @ts0/ui-sdk generate:catalog."
    )
  }
  const factories = checkBehaviors()
  console.log(
    `UI SDK ${version} parity: ${families} families, ${parts} catalog parts, ${aliases} re-exports, ${excludedParts} excluded parts, ${helpers} family helpers, ${excludedEntries} excluded entries covering ${excludedValues} runtime exports, ${factories} core factories.`
  )
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
