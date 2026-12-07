import ts from "typescript"
import { expect } from "vitest"
import { compile, type CompileOptions, type Data } from "../../src/index.js"

function cloneData<T>(val: T): T {
  if (val === null || typeof val !== "object") {
    return val
  }
  if (Array.isArray(val)) {
    return val.map((item) => cloneData(item)) as unknown as T
  }
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(val)) {
    Object.defineProperty(out, k, {
      value: cloneData(v),
      enumerable: true,
      writable: true,
      configurable: true,
    })
  }
  return out as T
}

function assertDeepStrictEqual(actual: unknown, expected: unknown): void {
  expect(actual).toStrictEqual(expected)
}

function normalizeOracleValue(val: unknown): Data | undefined {
  if (
    val === null ||
    val === undefined ||
    typeof val === "boolean" ||
    typeof val === "number" ||
    typeof val === "string"
  ) {
    return val
  }
  if (Array.isArray(val)) {
    return val.map((item) => {
      const norm = normalizeOracleValue(item)
      if (norm === undefined) {
        throw new Error("Oracle returned an array containing undefined")
      }
      return norm
    })
  }
  if (typeof val === "object") {
    const out: Record<string, Data> = {}
    for (const [k, v] of Object.entries(val)) {
      if (v === undefined) {
        continue
      }
      const norm = normalizeOracleValue(v)
      if (norm !== undefined) {
        Object.defineProperty(out, k, {
          value: norm,
          enumerable: true,
          writable: true,
          configurable: true,
        })
      }
    }
    return out
  }
  throw new Error(`Oracle returned unsupported value type: ${typeof val}`)
}

function collectKeyOrderTree(val: unknown): unknown {
  if (val === null || typeof val !== "object") {
    return typeof val
  }
  if (Array.isArray(val)) {
    return val.map(collectKeyOrderTree)
  }
  return Object.keys(val).map((k) => [
    k,
    collectKeyOrderTree((val as Record<string, unknown>)[k]),
  ])
}

function cloneHostArgs(args: readonly Data[]): unknown[] {
  return args.map((arg) => (arg === undefined ? undefined : cloneData(arg)))
}

function runNativeJsOracle(
  source: string,
  exportName: string,
  args: readonly Data[],
  imports?: CompileOptions["imports"]
): Data | undefined {
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      isolatedModules: true,
    },
  })

  const exportsObj: Record<string, unknown> = {}
  const requireFn = (modName: string): Record<string, unknown> => {
    const mod = imports?.[modName]
    if (!mod) {
      throw new Error(`Oracle missing import module "${modName}"`)
    }
    return mod
  }

  const factory = new Function("exports", "require", transpiled.outputText)
  factory(exportsObj, requireFn)

  const target = exportsObj[exportName]
  if (typeof target !== "function") {
    throw new Error(`Oracle missing exported function "${exportName}"`)
  }
  const raw = (target as (...a: unknown[]) => unknown)(...cloneHostArgs(args))
  return normalizeOracleValue(raw)
}

function assertDifferentialParity(
  source: string,
  exportName: string,
  cases: readonly (readonly Data[])[],
  makeImports?: () => CompileOptions["imports"]
): void {
  const safeImports = makeImports?.()
  const prog = compile(
    source,
    safeImports ? { imports: safeImports } : undefined
  )

  for (const args of cases) {
    const safeResult = prog.call(exportName, args)
    const oracleImports = makeImports?.()
    const oracleResult = runNativeJsOracle(
      source,
      exportName,
      args,
      oracleImports
    )
    assertDeepStrictEqual(safeResult, oracleResult)
    assertDeepStrictEqual(
      collectKeyOrderTree(safeResult),
      collectKeyOrderTree(oracleResult)
    )
  }
}

export { assertDeepStrictEqual, assertDifferentialParity, runNativeJsOracle }
