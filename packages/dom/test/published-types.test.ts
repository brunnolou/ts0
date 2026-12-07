import ts from "typescript"
import { expect, it } from "vitest"

it("types the published host and guest entries together without core or lib.dom", () => {
  const configPath = ts.sys.resolvePath("tsconfig.build.json")
  const buildConfig = ts.readConfigFile(configPath, ts.sys.readFile)
  expect(buildConfig.error).toBeUndefined()
  const config = ts.parseJsonConfigFileContent(
    buildConfig.config,
    ts.sys,
    ts.sys.getCurrentDirectory()
  )
  const build = ts.createProgram(config.fileNames, config.options)
  const root = "/ts0-dom-consumer"
  const installed = `${root}/node_modules/@ts0/dom`
  const files = new Map<string, string>()
  const emit = build.emit(undefined, (name, contents) => {
    const relativePath = name.slice(config.options.outDir!.length + 1)
    files.set(`${installed}/dist/${relativePath}`, contents)
  })
  expect(emit.emitSkipped).toBe(false)
  const manifest = JSON.parse(ts.sys.readFile("package.json")!)
  files.set(
    `${installed}/package.json`,
    JSON.stringify({ ...manifest, exports: manifest.publishConfig.exports })
  )
  files.set(`${installed}/guest.d.ts`, ts.sys.readFile("guest.d.ts")!)
  const source = `${root}/consumer.mts`
  files.set(
    source,
    `
    import { createDomScope, createHeadlessDriver, FULL_SLOT_GRANT } from "@ts0/dom"
    import { focus, measure, type Box } from "@ts0/dom/guest"
    import { measure as hostMeasure } from "@ts0/dom"
    const driver = createHeadlessDriver()
    const scope = createDomScope(driver, {
      slots: {},
      validateState: () => null,
      validateEffect: () => null
    })
    const node = driver.createNode()
    // @ts-expect-error grants are mandatory
    scope.attach("root", node)
    scope.attach("root", node, FULL_SLOT_GRANT)
    const box: Box | null = measure("root")
    focus("root")
  `
  )
  const options: ts.CompilerOptions = {
    strict: true,
    noEmit: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    lib: ["lib.es2022.d.ts"],
    types: [],
  }
  const host = ts.createCompilerHost(options)
  const directoryExists = host.directoryExists!
  const readFile = host.readFile
  const fileExists = host.fileExists
  host.directoryExists = (path) =>
    [...files.keys()].some((file) => file.startsWith(`${path}/`)) ||
    directoryExists(path)
  host.fileExists = (path) => files.has(path) || fileExists(path)
  host.readFile = (path) => files.get(path) ?? readFile(path)
  const consumer = ts.createProgram([source], options, host)
  const diagnostics = ts.getPreEmitDiagnostics(consumer)
  expect(diagnostics.map((error) => error.code)).toEqual([2305])
  expect(diagnostics[0]?.messageText).toContain("'measure'")
})
