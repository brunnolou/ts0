import { bind, Binder, LinkState } from "./bind.js"
import {
  escapeErrorIdent,
  makeError,
  spellingDistance,
  Ts0Error,
  type DiagnosticSource,
  type ImportBinding,
  type JsxImports,
  type ModuleSource,
  type ResolvedLimits,
} from "./errors.js"
import { parse } from "./parse.js"
import { scan } from "./scan.js"

type LinkInputs = {
  readonly source: string
  readonly modules?: ReadonlyMap<string, string>
  readonly limits: ResolvedLimits
  readonly jsx: boolean
  readonly imports: {
    readonly allowed: ReadonlyMap<string, ReadonlySet<string>>
    readonly jsx?: JsxImports
  }
  readonly implicit?: ReadonlyMap<string, ImportBinding>
  readonly jsxFallback?: string
}

function unknownModule(
  name: string,
  specifier: string | undefined,
  modules: ReadonlyMap<string, string>,
  host: ReadonlyMap<string, ReadonlySet<string>>
): string {
  let nearest: string | undefined
  let best = 4
  for (const keys of [modules.keys(), host.keys()]) {
    for (const key of keys) {
      const distance = spellingDistance(name, key)
      if (
        distance < best ||
        (distance === best && nearest !== undefined && key < nearest)
      ) {
        best = distance
        nearest = key
      }
    }
  }
  if (nearest !== undefined) {
    return `Unknown module "${escapeErrorIdent(name)}". Did you mean "${escapeErrorIdent(nearest)}"?`
  }
  if (specifier !== undefined) {
    return `Ask the host for "${escapeErrorIdent(specifier)}" from "${escapeErrorIdent(name)}" or inline it.`
  }
  return `Unknown module "${escapeErrorIdent(name)}".`
}

/** Parse reachable modules in declaration order and bind each dependency once. */
function link(inputs: LinkInputs) {
  const { modules, limits, imports, implicit, jsx } = inputs
  function parseText(text: string) {
    return parse(text, scan(text, limits, jsx), limits, jsx)
  }
  if (!modules?.size) {
    const bound = bind(
      inputs.source,
      parseText(inputs.source),
      imports.allowed,
      implicit,
      imports.jsx,
      inputs.jsxFallback
    )
    return { bound, modules: [] }
  }

  const registry = modules
  const exported = new Map<string, ReadonlyMap<string, number>>()
  const state = new LinkState(exported)
  const visiting = new Set<string>()
  let length = inputs.source.length

  function prepare(origin: DiagnosticSource): Binder {
    const parsed =
      typeof origin === "string" ? parseText(origin) : readModule(origin)
    for (const imp of parsed.imports) {
      const name = imp.module
      if (exported.has(name) || imports.allowed.has(name)) {
        continue
      }
      const dep = registry.get(name)
      if (dep === undefined) {
        throw makeError(
          "UNKNOWN_IMPORT",
          unknownModule(
            name,
            imp.specifiers[0]?.imported,
            registry,
            imports.allowed
          ),
          origin,
          imp.offset
        )
      }
      if (visiting.has(name)) {
        throw makeError(
          "IMPORT_CYCLE",
          `Circular import of guest module "${escapeErrorIdent(name)}".`,
          origin,
          imp.offset
        )
      }
      length += dep.length
      if (length > limits.maxSourceLength) {
        throw makeError(
          "SOURCE_LIMIT",
          `Importing "${escapeErrorIdent(name)}" exceeds the combined source limit of ${limits.maxSourceLength} characters.`,
          origin,
          imp.offset
        )
      }
      visiting.add(name)
      const dependency = prepare({ text: dep, module: name }).bindDeclarations()
      visiting.delete(name)
      exported.set(name, dependency.exportFnIds)
    }
    return new Binder(
      origin,
      parsed,
      imports.allowed,
      implicit,
      imports.jsx,
      typeof origin === "string" ? inputs.jsxFallback : undefined,
      state
    )
  }

  function readModule(origin: ModuleSource) {
    try {
      return parseText(origin.text)
    } catch (error) {
      if (error instanceof Ts0Error) {
        if (error.span) {
          throw new Ts0Error(error.code, error.message, {
            ...error.span,
            module: origin.module,
          })
        }
        throw new Ts0Error(
          error.code,
          `In "${escapeErrorIdent(origin.module)}": ${error.message}`
        )
      }
      throw error
    }
  }

  const bound = prepare(inputs.source).bindModule()
  return { bound, modules: [...exported.keys()].sort() }
}

export { link }
