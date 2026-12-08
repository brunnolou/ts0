import { readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { format, resolveConfig } from "prettier"
import ts from "typescript"

const snapshotFile = resolve(import.meta.dirname, "api-snapshot.json")

function publishedEntries() {
  const entries = {}
  for (const pkg of ["core", "ts0", "react", "dom", "style", "ai", "ui-sdk"]) {
    const dir = resolve(import.meta.dirname, "../packages", pkg)
    const manifest = JSON.parse(
      readFileSync(resolve(dir, "package.json"), "utf8")
    )
    for (const [subpath, target] of Object.entries(
      manifest.publishConfig.exports
    )) {
      entries[manifest.name + subpath.slice(1)] = resolve(dir, target.types)
    }
  }
  return entries
}

function resolveAlias(checker, symbol) {
  return symbol?.flags & ts.SymbolFlags.Alias
    ? checker.getAliasedSymbol(symbol)
    : symbol
}

function isTopLevel(declaration) {
  const statement = ts.isVariableDeclaration(declaration)
    ? declaration.parent.parent
    : declaration
  return ts.isSourceFile(statement.parent)
}

function extractApi(entries) {
  const program = ts.createProgram(Object.values(entries), {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    paths: Object.fromEntries(
      Object.entries(entries).map(([name, path]) => [name, [path]])
    ),
    strict: true,
    types: [],
    noEmit: true,
  })
  const checker = program.getTypeChecker()
  const printer = ts.createPrinter({
    removeComments: true,
    newLine: ts.NewLineKind.LineFeed,
  })
  const local = (file) =>
    !program.isSourceFileDefaultLibrary(file) &&
    !program.isSourceFileFromExternalLibrary(file)
  const diagnostics = ts
    .getPreEmitDiagnostics(program)
    .filter((d) => !d.file || local(d.file))
  if (diagnostics.length) {
    throw new Error(
      ts.formatDiagnostics(
        diagnostics,
        ts.createCompilerHost(program.getCompilerOptions())
      )
    )
  }
  const exportsByEntry = new Map()
  const publicNames = new Map()
  for (const name of Object.keys(entries).sort()) {
    const module = checker.getSymbolAtLocation(
      program.getSourceFile(entries[name])
    )
    const exported = checker
      .getExportsOfModule(module)
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    exportsByEntry.set(name, exported)
    for (const symbol of exported) {
      const target = resolveAlias(checker, symbol)
      if (!publicNames.has(target)) {
        publicNames.set(target, `${name}.${symbol.name}`)
      }
    }
  }
  const runtime = exportsByEntry.get("ts0")
  const core = exportsByEntry.get("@ts0/core")
  if (
    runtime &&
    (runtime.length !== core?.length ||
      runtime.some(
        (symbol, index) =>
          symbol.name !== core[index].name ||
          resolveAlias(checker, symbol) !==
            resolveAlias(checker, core[index]) ||
          Boolean(checker.getTypeOnlyAliasDeclaration(symbol)) !==
            Boolean(checker.getTypeOnlyAliasDeclaration(core[index]))
      ))
  ) {
    throw new Error("ts0 must reexport the root API of @ts0/core.")
  }

  return Object.fromEntries(
    [...exportsByEntry].map(([entry, symbols]) => {
      return [
        entry,
        Object.fromEntries(
          symbols.map((symbol) => [
            symbol.name,
            signature(entry, symbol, { checker, printer, local, publicNames }),
          ])
        ),
      ]
    })
  )
}

// Include declarations reachable through an export (overloads, helper types,
// unique symbols, etc.). Other public declarations have their own snapshot.
function signature(entry, exported, { checker, printer, local, publicNames }) {
  const target = resolveAlias(checker, exported)
  const value =
    target.flags & ts.SymbolFlags.Value &&
    !checker.getTypeOnlyAliasDeclaration(exported)
  const kind = value ? "value" : "type"
  const sections = new Set()
  const reachable = new Set([target])
  for (const symbol of reachable) {
    const declarations = symbol.getDeclarations()
    if (!declarations?.length) {
      throw new Error(`Missing declaration for ${symbol.name}`)
    }
    const references = new Set()
    function visit(node) {
      if (ts.isIdentifier(node)) {
        const binding = checker.getSymbolAtLocation(node)
        const ref = resolveAlias(checker, binding)
        if (ref && ref !== symbol) {
          const publicName = publicNames.get(ref)
          const decl = ref.declarations?.[0]
          if (publicName && publicName !== `${entry}.${node.text}`) {
            references.add(`${node.text} = ${publicName}`)
          } else if (
            !publicName &&
            decl?.parent &&
            local(decl.getSourceFile()) &&
            isTopLevel(decl)
          ) {
            reachable.add(ref)
            if (node.text !== ref.name) {
              references.add(`${node.text} = ${ref.name}`)
            }
          } else if (!publicName && binding.flags & ts.SymbolFlags.Alias) {
            const source = ts.findAncestor(
              binding.declarations?.[0],
              ts.isImportDeclaration
            )
            if (source && !source.moduleSpecifier.text.startsWith(".")) {
              const bindingDecl = binding.declarations?.[0]
              const exportedName =
                bindingDecl && ts.isImportSpecifier(bindingDecl)
                  ? (bindingDecl.propertyName ?? bindingDecl.name).text
                  : binding.name
              const targetName =
                ref.flags & ts.SymbolFlags.ValueModule ? exportedName : ref.name
              references.add(
                `${node.text} = ${source.moduleSpecifier.text}.${targetName}`
              )
            }
          }
        }
      }
      ts.forEachChild(node, visit)
    }
    const signatures = declarations.map((decl) => {
      visit(decl)
      const node = ts.isVariableDeclaration(decl)
        ? ts.factory.createVariableStatement(
            undefined,
            ts.factory.createVariableDeclarationList([decl], decl.parent.flags)
          )
        : decl
      return printer.printNode(
        ts.EmitHint.Unspecified,
        node,
        decl.getSourceFile()
      )
    })
    sections.add([...signatures, ...[...references].sort()].join("\n"))
  }
  return [kind, ...[...sections].sort().flatMap((text) => text.split("\n"))]
}

function diffApi(before, after) {
  const changes = []
  for (const entry of [
    ...new Set([...Object.keys(before), ...Object.keys(after)]),
  ].sort()) {
    if (!Object.hasOwn(before, entry) || !Object.hasOwn(after, entry)) {
      changes.push(
        `${Object.hasOwn(after, entry) ? "Added" : "Removed"} entry ${entry}`
      )
    }
    const a = before[entry] ?? {}
    const b = after[entry] ?? {}
    for (const name of [
      ...new Set([...Object.keys(a), ...Object.keys(b)]),
    ].sort()) {
      if (!Object.hasOwn(a, name)) {
        changes.push(`Added ${entry} / ${name}`)
      } else if (!Object.hasOwn(b, name)) {
        changes.push(`Removed ${entry} / ${name}`)
      } else if (JSON.stringify(a[name]) !== JSON.stringify(b[name])) {
        changes.push(
          `Changed ${entry} / ${name}`,
          ...a[name].map((line) => `- ${line}`),
          ...b[name].map((line) => `+ ${line}`)
        )
      }
    }
  }
  return changes
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const api = extractApi(publishedEntries())
  if (process.argv.includes("--update")) {
    writeFileSync(
      snapshotFile,
      await format(JSON.stringify(api), {
        ...(await resolveConfig(snapshotFile)),
        filepath: snapshotFile,
      })
    )
  } else {
    const changes = diffApi(JSON.parse(readFileSync(snapshotFile, "utf8")), api)
    if (changes.length) {
      console.error(
        changes.join("\n") +
          "\nReview the changes. To accept them, run pnpm check:api --update."
      )
      process.exitCode = 1
    } else {
      console.log(
        `Public API matches the snapshot for ${Object.keys(api).length} entry points.`
      )
    }
  }
}

export { diffApi, extractApi }
