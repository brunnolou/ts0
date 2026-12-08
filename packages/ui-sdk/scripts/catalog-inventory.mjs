import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, resolve } from "node:path"
import ts from "typescript"

const require = createRequire(new URL("../package.json", import.meta.url))

function publicDeclarations(packageName, excluded = new Set()) {
  const manifest = require.resolve(`${packageName}/package.json`)
  const { exports, version } = JSON.parse(readFileSync(manifest, "utf8"))
  const entries = Object.entries(exports).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0
  )
  const files = new Map()
  for (const [entry, target] of entries) {
    if (excluded.has(entry)) {
      continue
    }
    if (entry.includes("*") || typeof target.types !== "string") {
      throw new Error(`Missing public declaration for ${packageName}${entry}`)
    }
    files.set(entry, resolve(dirname(manifest), target.types))
  }
  const program = ts.createProgram([...files.values()], {
    strict: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
  })
  const checker = program.getTypeChecker()
  const values = new Map()
  for (const [entry, file] of files) {
    const source = program.getSourceFile(file)
    const module = source && checker.getSymbolAtLocation(source)
    if (!module) {
      throw new Error(`Cannot read public declaration ${file}`)
    }
    values.set(
      entry,
      new Map(
        checker
          .getExportsOfModule(module)
          .filter(
            (symbol) =>
              !(symbol.flags & ts.SymbolFlags.Alias) ||
              !checker.getTypeOnlyAliasDeclaration(symbol)
          )
          .map((symbol) => [
            symbol.name,
            symbol.flags & ts.SymbolFlags.Alias
              ? checker.getAliasedSymbol(symbol)
              : symbol,
          ])
          .filter(([, symbol]) => symbol.flags & ts.SymbolFlags.Value)
      )
    )
  }
  return {
    checker,
    entries: new Set(entries.map(([name]) => name)),
    values,
    version,
  }
}

export { publicDeclarations }
