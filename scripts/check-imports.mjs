import { readdirSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import ts from "typescript"

const rootDir = resolve(fileURLToPath(import.meta.url), "../..")

const CORE_SRC_DIR = resolve(rootDir, "packages/core/src")
const DOM_SRC_DIR = resolve(rootDir, "packages/dom/src")
const REACT_SRC_DIR = resolve(rootDir, "packages/react/src")
const AI_SRC_DIR = resolve(rootDir, "packages/ai/src")
const STYLE_SRC_DIR = resolve(rootDir, "packages/style/src")

const ALLOWED_CORE_IMPORTS = {
  "errors.ts": new Set(),
  "ast.ts": new Set(["errors.ts"]),
  "scan.ts": new Set(["errors.ts", "ast.ts"]),
  "parse.ts": new Set(["errors.ts", "ast.ts"]),
  "bind.ts": new Set(["errors.ts", "ast.ts"]),
  "budget.ts": new Set(["errors.ts"]),
  "value.ts": new Set(["errors.ts", "ast.ts", "budget.ts"]),
  "intrinsics.ts": new Set(["errors.ts", "budget.ts", "value.ts"]),
  "vm.ts": new Set([
    "errors.ts",
    "ast.ts",
    "budget.ts",
    "value.ts",
    "intrinsics.ts",
  ]),
  "boundary.ts": new Set([
    "errors.ts",
    "ast.ts",
    "budget.ts",
    "value.ts",
    "vm.ts",
    "task-types.ts",
  ]),
  "task-types.ts": new Set(["errors.ts"]),
  "link.ts": new Set(["bind.ts", "errors.ts", "parse.ts", "scan.ts"]),
  "task-front.ts": new Set([
    "ast.ts",
    "bind.ts",
    "errors.ts",
    "parse.ts",
    "scan.ts",
  ]),
  "vm-task.ts": new Set(["ast.ts", "errors.ts", "value.ts", "vm.ts"]),
  "task-journal.ts": new Set(["journal-io.ts", "task-types.ts", "value.ts"]),
  "journal-io.ts": new Set(["boundary.ts", "task-types.ts"]),
  "task-driver.ts": new Set(["boundary.ts", "task-types.ts"]),
  "async.ts": new Set(["async-program.ts", "task-types.ts"]),
  "async-program.ts": new Set([
    "boundary.ts",
    "budget.ts",
    "errors.ts",
    "task-driver.ts",
    "task-front.ts",
    "task-types.ts",
    "value.ts",
    "vm.ts",
    "vm-task.ts",
  ]),
  "durable.ts": new Set([
    "async-program.ts",
    "boundary.ts",
    "budget.ts",
    "errors.ts",
    "journal-io.ts",
    "task-driver.ts",
    "task-journal.ts",
    "task-types.ts",
  ]),
  "index.ts": new Set(["errors.ts", "boundary.ts", "link.ts"]),
  "source.ts": new Set([
    "errors.ts",
    "scan.ts",
    "parse.ts",
    "link.ts",
    "boundary.ts",
  ]),
}

function checkAsyncLayers() {
  const pending = ["async.ts"]
  const visited = new Set()
  while (pending.length) {
    const file = pending.pop()
    if (visited.has(file)) {
      continue
    }
    if (["durable.ts", "task-journal.ts", "journal-io.ts"].includes(file)) {
      throw new Error(`@ts0/core/async: the import allowlist reaches ${file}`)
    }
    visited.add(file)
    pending.push(...ALLOWED_CORE_IMPORTS[file])
  }
}

// The journal codec takes parsed values. The driver receives adapter operations.
const DURABLE_BOUNDARY_IMPORTS = {
  "journal-io.ts": new Set(["applyHost", "taskSignal"]),
  "task-driver.ts": new Set(["observeReply", "taskTurn"]),
}

const ALLOWED_DOM_IMPORTS = {
  "types.ts": new Set(),
  "policy.ts": new Set(["types.ts"]),
  "scope.ts": new Set(["types.ts", "policy.ts"]),
  "headless-driver.ts": new Set(["types.ts"]),
  "browser-driver.ts": new Set(["types.ts"]),
  "index.ts": new Set([
    "types.ts",
    "policy.ts",
    "scope.ts",
    "headless-driver.ts",
    "browser-driver.ts",
  ]),
}

const ALLOWED_REACT_IMPORTS = {
  "types.ts": new Set(),
  "catalog.ts": new Set(["types.ts", "compile-view.ts"]),
  "compile-view.ts": new Set(["types.ts"]),
  "stream.ts": new Set(["types.ts", "compile-view.ts"]),
  "resolver.ts": new Set(["types.ts", "compile-view.ts"]),
  "react-adapter.ts": new Set([
    "types.ts",
    "catalog.ts",
    "compile-view.ts",
    "stream.ts",
  ]),
  "index.ts": new Set([
    "types.ts",
    "catalog.ts",
    "compile-view.ts",
    "stream.ts",
    "resolver.ts",
    "react-adapter.ts",
  ]),
}

const ALLOWED_STYLE_IMPORTS = {
  "style-properties.ts": new Set(),
  "values.ts": new Set(),
  "style.ts": new Set(["style-properties.ts", "values.ts"]),
  "index.ts": new Set(["style.ts", "values.ts"]),
}

const ALLOWED_AI_IMPORTS = {
  "async.ts": new Set(["run-tool.ts"]),
  "index.ts": new Set(["run-tool.ts"]),
  "react.ts": new Set([
    "selection-context.ts",
    "source-tools.ts",
    "view-tool-schemas.ts",
  ]),
  "run-tool.ts": new Set(),
  "selection-context.ts": new Set(["source-tools.ts", "view-tool-schemas.ts"]),
  "source-tools.ts": new Set(),
  "view-tool-schemas.ts": new Set(),
}

const AI_EXTERNALS = {
  "async.ts": { "@ts0/core/async": "runtime", ai: "runtime" },
  "index.ts": { "@ts0/core": "runtime", ai: "runtime" },
  "react.ts": { "@ts0/core": "type", "@ts0/react": "runtime", ai: "type" },
  "run-tool.ts": { "@ts0/core": "runtime", ai: "type", zod: "runtime" },
  "selection-context.ts": {
    "@ts0/core/source": "runtime",
    "@ts0/react": "type",
  },
  "source-tools.ts": { "@ts0/core/source": "runtime" },
  "view-tool-schemas.ts": { ai: "type", zod: "runtime" },
}

function externalPolicy(pkgLabel, file, spec) {
  if (pkgLabel === "@ts0/ai") {
    return Object.hasOwn(AI_EXTERNALS[file], spec)
      ? AI_EXTERNALS[file][spec]
      : undefined
  }
  if (pkgLabel === "@ts0/react" && spec === "@ts0/core/source") {
    return file === "compile-view.ts" ? "runtime" : undefined
  }
  if (spec === "@ts0/core") {
    if (pkgLabel === "@ts0/dom") {
      return "type"
    }
    if (pkgLabel === "@ts0/react") {
      if (file === "compile-view.ts") {
        return "runtime"
      }
      if (
        ["catalog.ts", "types.ts", "stream.ts", "resolver.ts"].includes(file)
      ) {
        return "type"
      }
    }
  }
  if (pkgLabel === "@ts0/react" && spec === "react") {
    if (file === "react-adapter.ts") {
      return "runtime"
    }
    if (file === "types.ts") {
      return "type"
    }
  }
}

const BROWSER_GLOBALS = new Set([
  "window",
  "document",
  "navigator",
  "location",
  "customElements",
  "localStorage",
  "sessionStorage",
  "HTMLElement",
  "Element",
  "ResizeObserver",
  "MutationObserver",
  "IntersectionObserver",
  "getComputedStyle",
])

function isTypeOnlyImport(decl) {
  const clause = decl.importClause
  if (!clause) {
    return false
  }
  if (clause.isTypeOnly) {
    return true
  }
  if (clause.name) {
    return false
  }
  if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
    return (
      clause.namedBindings.elements.length > 0 &&
      clause.namedBindings.elements.every((el) => el.isTypeOnly)
    )
  }
  return false
}

function isTypeOnlyExport(decl) {
  if (decl.isTypeOnly) {
    return true
  }
  if (decl.exportClause && ts.isNamedExports(decl.exportClause)) {
    return (
      decl.exportClause.elements.length > 0 &&
      decl.exportClause.elements.every((el) => el.isTypeOnly)
    )
  }
  return false
}

function checkCommonAstNode(node, pkgLabel, file, errors) {
  if (
    ts.isCallExpression(node) &&
    node.expression.kind === ts.SyntaxKind.ImportKeyword
  ) {
    errors.push(`${pkgLabel}/${file}: dynamic import() is forbidden`)
  }

  if (
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    (node.expression.text === "eval" || node.expression.text === "Function")
  ) {
    errors.push(
      `${pkgLabel}/${file}: call to ${node.expression.text}() is forbidden`
    )
  }

  if (
    ts.isNewExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === "Function"
  ) {
    errors.push(`${pkgLabel}/${file}: new Function() is forbidden`)
  }

  if (ts.isIdentifier(node) && node.text === "meriyah") {
    errors.push(`${pkgLabel}/${file}: reference to meriyah is forbidden`)
  }

  if (
    (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
    (node.text.startsWith("node:") || node.text === "meriyah")
  ) {
    errors.push(
      `${pkgLabel}/${file}: forbidden string reference "${node.text}"`
    )
  }
}

function isNonTypeIdentifierRef(node) {
  const parent = node.parent
  if (!parent) {
    return false
  }
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) {
    return false
  }
  if (ts.isPropertyAssignment(parent) && parent.name === node) {
    return false
  }
  if (
    ts.isTypeReferenceNode(parent) ||
    ts.isExpressionWithTypeArguments(parent)
  ) {
    return false
  }
  return true
}

function checkTopLevelDomAccess(sf, pkgLabel, file, errors) {
  function visitTopLevel(node) {
    if (
      ts.isTypeNode(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isImportDeclaration(node) ||
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isArrowFunction(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isGetAccessorDeclaration(node) ||
      ts.isSetAccessorDeclaration(node)
    ) {
      return
    }
    if (
      ts.isIdentifier(node) &&
      BROWSER_GLOBALS.has(node.text) &&
      isNonTypeIdentifierRef(node)
    ) {
      errors.push(
        `${pkgLabel}/${file}: top-level browser global "${node.text}" breaks SSR/edge safety`
      )
    }
    if (
      (ts.isPropertyAccessExpression(node) ||
        ts.isElementAccessExpression(node)) &&
      ts.isIdentifier(node.expression) &&
      ["globalThis", "self", "global"].includes(node.expression.text)
    ) {
      const property = ts.isPropertyAccessExpression(node)
        ? node.name.text
        : ts.isStringLiteralLike(node.argumentExpression)
          ? node.argumentExpression.text
          : undefined
      if (property && BROWSER_GLOBALS.has(property)) {
        errors.push(
          `${pkgLabel}/${file}: top-level browser global "${property}" breaks SSR/edge safety`
        )
      }
    }
    ts.forEachChild(node, visitTopLevel)
  }
  ts.forEachChild(sf, visitTopLevel)
}

function checkPackage({ pkgLabel, srcDir, allowedImports }) {
  const files = readdirSync(srcDir)
    .filter((f) => f.endsWith(".ts"))
    .sort()
  const errors = []
  const sealed = pkgLabel === "@ts0/style"

  for (const file of files) {
    const full = resolve(srcDir, file)
    const text = readFileSync(full, "utf8")

    if (!Object.hasOwn(allowedImports, file)) {
      errors.push(`${pkgLabel}: unexpected source file in src/: ${file}`)
      continue
    }

    const sf = ts.createSourceFile(
      full,
      text,
      ts.ScriptTarget.ES2022,
      true,
      ts.ScriptKind.TS
    )
    const allowed = allowedImports[file]

    function checkSpecifier(spec, typeOnly) {
      if (!spec.startsWith("./")) {
        const policy = externalPolicy(pkgLabel, file, spec)
        if (policy === undefined || (policy === "type" && !typeOnly)) {
          errors.push(
            `${pkgLabel}/${file}: disallowed external import or re-export "${spec}"`
          )
        }
      } else {
        const target = spec.slice(2).replace(/\.js$/, ".ts")
        if (!allowed.has(target)) {
          errors.push(
            `${pkgLabel}/${file}: disallowed layer import or re-export "${spec}" (resolved ${target})`
          )
        }
      }
    }

    function visit(node) {
      checkCommonAstNode(node, pkgLabel, file, errors)

      if (
        (pkgLabel === "@ts0/react" || sealed) &&
        ((ts.isIdentifier(node) &&
          (node.text === "eval" || node.text === "Function")) ||
          (ts.isStringLiteralLike(node) &&
            ["eval", "Function", "esbuild", "zod"].includes(node.text)))
      ) {
        errors.push(
          `${pkgLabel}/${file}: forbidden runtime reference "${node.text}"`
        )
      }

      if (
        sealed &&
        (ts.isImportEqualsDeclaration(node) ||
          (ts.isIdentifier(node) && node.text === "require"))
      ) {
        errors.push(`${pkgLabel}/${file}: CommonJS imports are forbidden`)
      }

      if (
        sealed &&
        ts.isImportTypeNode(node) &&
        ts.isLiteralTypeNode(node.argument) &&
        ts.isStringLiteral(node.argument.literal)
      ) {
        checkSpecifier(node.argument.literal.text, true)
      }

      if (ts.isImportDeclaration(node)) {
        if (!ts.isStringLiteral(node.moduleSpecifier)) {
          errors.push(`${pkgLabel}/${file}: non-literal import specifier`)
        } else {
          checkSpecifier(node.moduleSpecifier.text, isTypeOnlyImport(node))
          const boundaryImports =
            pkgLabel === "@ts0/core" &&
            node.moduleSpecifier.text === "./boundary.js" &&
            DURABLE_BOUNDARY_IMPORTS[file]
          if (boundaryImports) {
            const bindings = node.importClause?.namedBindings
            if (
              node.importClause?.name ||
              !bindings ||
              !ts.isNamedImports(bindings) ||
              bindings.elements.some(
                (binding) =>
                  !boundaryImports.has(
                    (binding.propertyName ?? binding.name).text
                  )
              )
            ) {
              errors.push(
                `${pkgLabel}/${file}: use only its allowed boundary operations`
              )
            }
          }
        }
      }

      if (ts.isExportDeclaration(node)) {
        if (!node.exportClause || ts.isNamespaceExport(node.exportClause)) {
          errors.push(`${pkgLabel}/${file}: wildcard export * is forbidden`)
        }
        if (node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
          checkSpecifier(node.moduleSpecifier.text, isTypeOnlyExport(node))
        }
      }

      if (pkgLabel === "@ts0/core") {
        checkCoreBoundaryAccess(node, file, errors)
      }

      ts.forEachChild(node, visit)
    }

    visit(sf)
    if (pkgLabel !== "@ts0/core") {
      checkTopLevelDomAccess(sf, pkgLabel, file, errors)
    }
  }

  return { count: files.length, errors }
}

function checkCoreBoundaryAccess(node, file, errors) {
  if (
    file !== "boundary.ts" &&
    ts.isIdentifier(node) &&
    node.text === "Reflect" &&
    isNonTypeIdentifierRef(node)
  ) {
    errors.push(`@ts0/core/${file}: Reflect belongs strictly in boundary.ts`)
  }
  if (
    (ts.isPropertyAccessExpression(node) ||
      ts.isElementAccessExpression(node)) &&
    ts.isIdentifier(node.expression)
  ) {
    const obj = node.expression.text
    const prop = ts.isPropertyAccessExpression(node)
      ? node.name.text
      : ts.isStringLiteralLike(node.argumentExpression)
        ? node.argumentExpression.text
        : undefined
    if (obj === "JSON" && prop === "parse" && file !== "journal-io.ts") {
      errors.push(`@ts0/core/${file}: JSON.parse belongs in journal-io.ts`)
    }
    if (
      file !== "boundary.ts" &&
      obj === "Object" &&
      [
        "getOwnPropertyDescriptor",
        "getOwnPropertyDescriptors",
        "getPrototypeOf",
      ].includes(prop)
    ) {
      errors.push(
        `@ts0/core/${file}: ${obj}.${prop} belongs strictly in boundary.ts`
      )
    }
  }
}

checkAsyncLayers()
const coreRes = checkPackage({
  pkgLabel: "@ts0/core",
  srcDir: CORE_SRC_DIR,
  allowedImports: ALLOWED_CORE_IMPORTS,
})

const domRes = checkPackage({
  pkgLabel: "@ts0/dom",
  srcDir: DOM_SRC_DIR,
  allowedImports: ALLOWED_DOM_IMPORTS,
})

const reactRes = checkPackage({
  pkgLabel: "@ts0/react",
  srcDir: REACT_SRC_DIR,
  allowedImports: ALLOWED_REACT_IMPORTS,
})

const styleRes = checkPackage({
  pkgLabel: "@ts0/style",
  srcDir: STYLE_SRC_DIR,
  allowedImports: ALLOWED_STYLE_IMPORTS,
})

const aiRes = checkPackage({
  pkgLabel: "@ts0/ai",
  srcDir: AI_SRC_DIR,
  allowedImports: ALLOWED_AI_IMPORTS,
})

const allErrors = [
  ...aiRes.errors,
  ...coreRes.errors,
  ...domRes.errors,
  ...reactRes.errors,
  ...styleRes.errors,
]
if (allErrors.length > 0) {
  console.error("AST import / layer architecture check failed:")
  for (const e of allErrors) {
    console.error(`  - ${e}`)
  }
  process.exit(1)
}

console.log(
  `Checked ${coreRes.count} @ts0/core, ${domRes.count} @ts0/dom, ${reactRes.count} @ts0/react, ${styleRes.count} @ts0/style, and ${aiRes.count} @ts0/ai source files via TS AST.`
)
