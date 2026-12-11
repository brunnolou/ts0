import { deepEqual, equal, ok } from "node:assert/strict"
import { execFileSync } from "node:child_process"
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, posix } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const root = fileURLToPath(new URL("../", import.meta.url))
const temp = mkdtempSync(join(tmpdir(), "ts0-consumer-"))
const consumer = join(temp, "consumer")
const consumerUrl = pathToFileURL(consumer + "/")
const packages = ["core", "ts0", "dom", "react", "style", "ai", "ui-sdk"]
const skill = "skills/ts0"
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"))
const writeJson = (path, data) =>
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n")
const run = (binary, args, cwd = consumer) =>
  execFileSync(binary, args, { cwd, stdio: "inherit" })

function pack() {
  const tarballs = {}
  const versions = Object.fromEntries(
    packages.map((name) => {
      const pkg = readJson(join(root, "packages", name, "package.json"))
      return [pkg.name, pkg.version]
    })
  )
  for (const name of packages) {
    const dir = join(root, "packages", name)
    const manifest = readJson(join(dir, "package.json"))
    const { version } = manifest
    const filename = `${manifest.name.replace(/^@/, "").replace("/", "-")}-${version}.tgz`
    run("pnpm", ["pack", "--pack-destination", temp], dir)
    const packed = JSON.parse(
      execFileSync(
        "tar",
        ["-xOf", join(temp, filename), "package/package.json"],
        { encoding: "utf8" }
      )
    )
    equal(packed.version, version)
    for (const field of ["dependencies", "peerDependencies"]) {
      for (const [dependency, range] of Object.entries(manifest[field] ?? {})) {
        if (range === "workspace:*") {
          equal(packed[field]?.[dependency], versions[dependency])
        }
      }
    }
    ok(packed.exports["."].default.startsWith("./dist/"))
    if (name === "core") {
      deepEqual(Object.keys(packed.exports).sort(), [
        ".",
        "./async",
        "./durable",
        "./source",
      ])
      checkSkillLinks(join(temp, filename))
    }
    if (name === "ts0") {
      deepEqual(packed.dependencies, { "@ts0/core": packed.version })
    }
    if (name === "ai") {
      deepEqual(Object.keys(packed.exports).sort(), [
        ".",
        "./async",
        "./preview",
        "./react",
        "./view-script",
      ])
      equal(packed.peerDependenciesMeta["@ts0/react"].optional, true)
    }
    if (name === "ui-sdk") {
      deepEqual(packed.exports, {
        ".": { types: "./dist/index.d.ts", default: "./dist/index.js" },
      })
    }
    tarballs[packed.name] = `file:../${filename}`
  }
  return tarballs
}

// Every relative link in the agent skill must resolve inside the tarball.
function checkSkillLinks(tarball) {
  const tar = (flags, ...paths) =>
    execFileSync("tar", [flags, tarball, ...paths], { encoding: "utf8" })
  const entries = new Set(tar("-tf").split("\n"))
  ok(entries.has(`package/${skill}/SKILL.md`))
  const pages = [...entries].filter(
    (entry) => entry.startsWith(`package/${skill}/`) && entry.endsWith(".md")
  )
  for (const page of pages) {
    const prose = tar("-xOf", page).replace(/^(`{3,})[\s\S]*?^\1/gm, "")
    for (const [, target] of prose.matchAll(/\]\((?![a-z]+:)([^)#]*)/g)) {
      const linked = posix.join(posix.dirname(page), target)
      ok(!target || entries.has(linked), `${page} links to missing ${target}`)
    }
  }
}

function extractSnippets() {
  const guides = [
    "README.md",
    "docs/boundary-identity.md",
    ...packages.map((name) => `packages/${name}/README.md`),
    ...readdirSync(join(root, "packages/core", skill, "references")).map(
      (file) => `packages/core/${skill}/references/${file}`
    ),
  ]
  const snippets = new Set()
  for (const path of guides) {
    const source = readFileSync(join(root, path), "utf8")
    const blocks = [
      ...source.matchAll(
        /<!-- consumer: ((?:guest\/)?[a-z-]+\.(?:tsx?|js)) -->\s*```(?:tsx?|js)\n([\s\S]*?)\n```/g
      ),
    ]
    equal(blocks.length, [...source.matchAll(/<!-- consumer:/g)].length, path)
    for (const [, file, body] of blocks) {
      ok(!snippets.has(file), `Duplicate snippet ${file}`)
      snippets.add(file)
      const destination = join(consumer, file)
      mkdirSync(dirname(destination), { recursive: true })
      writeFileSync(destination, body + "\n")
    }
  }
  return [...snippets].sort()
}

const react = readJson(join(root, "examples/workbench/package.json"))
const story = readJson(join(root, "examples/story/package.json"))
const uiSdk = readJson(join(root, "packages/ui-sdk/package.json"))
const typescript = readJson(
  join(root, "node_modules/typescript/package.json")
).version

try {
  const tarballs = pack()
  mkdirSync(consumer)
  writeJson(join(consumer, "package.json"), {
    private: true,
    type: "module",
    dependencies: {
      ...tarballs,
      ai: story.dependencies.ai,
      "@types/node": story.devDependencies["@types/node"],
      "@types/json-schema": "7.0.15",
      "@ui-sdk/core": uiSdk.devDependencies["@ui-sdk/core"],
      "@ui-sdk/react": uiSdk.devDependencies["@ui-sdk/react"],
      zod: story.dependencies.zod,
      react: react.dependencies.react,
      "react-dom": react.dependencies["react-dom"],
      "@types/react": react.devDependencies["@types/react"],
      "@types/react-dom": react.devDependencies["@types/react-dom"],
      typescript,
    },
    pnpm: { overrides: tarballs },
  })
  run("pnpm", ["install", "--no-frozen-lockfile"])

  const files = extractSnippets()
  writeFileSync(
    join(consumer, "ai-tools.ts"),
    `
    import { streamText } from "ai"
    import { createTs0Tools } from "@ts0/ai"
    import { createTs0AsyncTools } from "@ts0/ai/async"
    import { createTs0ViewTools } from "@ts0/ai/react"
    import {
      createTs0ViewAuthoringTools,
      viewScriptSchema,
    } from "@ts0/ai/view-script"
    import { createDomPreviewAdapter } from "@ts0/ai/preview"
    import { defineCatalog } from "@ts0/react"

    const sync = createTs0Tools()
    const async = createTs0AsyncTools()
    const catalog = defineCatalog({ components: {} })
    const view = createTs0ViewTools({ catalog })
    const document = {
      read: () => ({ revision: 1, source: "export const View = () => null" }),
      commit: () => false,
    }
    // Creating the adapter reads no browser globals.
    const authoring = createTs0ViewAuthoringTools({
      catalog,
      document,
      preview: createDomPreviewAdapter({ components: {} }),
    })

    // Check compatibility with the SDK without making a model request.
    export const stream = (model: Parameters<typeof streamText>[0]["model"]) =>
      streamText({
        model,
        prompt: "Read the view.",
        tools: { ...sync.tools, ...async.tools, ...authoring.tools },
      })

    // A server without the catalog offers the same script tool.
    export const schemaOnly = (model: Parameters<typeof streamText>[0]["model"]) =>
      streamText({
        model,
        prompt: "Edit the view.",
        tools: viewScriptSchema({ module: catalog.module }).tools,
      })

    export async function checkAdapters() {
      const options = { toolCallId: "test", messages: [], context: {} }
      const value = await sync.tools.run_ts.execute({ source: "export const run = () => 42" }, options)
      const error = await async.tools.run_ts_async.execute({
        source: "export async function run() { return missing }",
      }, options)
      const outline = await view.execute("read_view", {}, document)
      const script = await authoring.execute("run_view_script", {
        source: 'import { search } from "ts0:view"; export async function run() { const found = await search({ query: "View" }); return found.ok }',
      })
      return [
        "ok" in value && value.ok && "value" in value && value.value,
        "ok" in error && !error.ok && error.error.code,
        outline.ok && "outline" in outline,
        script.ok && "value" in script && script.value,
      ]
    }
    `
  )
  files.push("ai-tools.ts")
  writeFileSync(
    join(consumer, "react-library.ts"),
    `
    import { defineCatalog, prop } from "@ts0/react"

    export const flag = prop.boolean()
    export const catalog = defineCatalog({
      components: {
        Control: { props: { flag, onEdit: prop.action(prop.string()) } },
      },
    })
  `
  )
  writeFileSync(
    join(consumer, "runtime.mjs"),
    `
    import * as core from "@ts0/core"
    import * as ts0 from "ts0"

    export { core, ts0 }
    export { createElement as h } from "react"
    export { renderToString } from "react-dom/server"
    export { createDomScope, createHeadlessDriver } from "@ts0/dom"
  `
  )
  const shared = { target: "ES2023", strict: true, skipLibCheck: false }
  for (const [module, moduleResolution] of [
    ["NodeNext", "NodeNext"],
    ["ESNext", "Bundler"],
  ]) {
    const outDir = `out-${moduleResolution}`
    writeJson(join(consumer, "tsconfig.host.json"), {
      compilerOptions: {
        ...shared,
        module,
        moduleResolution,
        lib: ["ES2023", "DOM", "DOM.Iterable"],
        allowJs: true,
        checkJs: true,
        jsx: "react-jsx",
        outDir,
      },
      files: files.filter((file) => !file.startsWith("guest/")),
    })
    writeJson(join(consumer, "tsconfig.guest.json"), {
      compilerOptions: {
        ...shared,
        module,
        moduleResolution,
        lib: ["ES2023"],
        types: [],
        noEmit: true,
      },
      files: files.filter((file) => file.startsWith("guest/")),
    })
    writeJson(join(consumer, "tsconfig.library.json"), {
      compilerOptions: {
        ...shared,
        module,
        moduleResolution,
        declaration: true,
        emitDeclarationOnly: true,
        outDir,
      },
      files: ["react-library.ts"],
    })
    run("pnpm", ["exec", "tsc", "-p", "tsconfig.host.json"])
    run("pnpm", ["exec", "tsc", "-p", "tsconfig.guest.json"])
    run("pnpm", ["exec", "tsc", "-p", "tsconfig.library.json"])
    await verifyRuntime(outDir)
    console.log(
      `Packed README examples and React declaration emit passed with ${moduleResolution}.`
    )
  }

  const standalone = join(temp, "dom-only")
  mkdirSync(standalone)
  writeJson(join(standalone, "package.json"), {
    private: true,
    type: "module",
    dependencies: { "@ts0/dom": tarballs["@ts0/dom"] },
  })
  run(
    "pnpm",
    ["install", "--no-frozen-lockfile", "--config.auto-install-peers=false"],
    standalone
  )
  deepEqual(readdirSync(join(standalone, "node_modules", "@ts0")), ["dom"])
  writeFileSync(
    join(standalone, "index.ts"),
    `import { createHeadlessDriver } from "@ts0/dom"; createHeadlessDriver().createNode({ width: 20 });\n`
  )
  writeJson(join(standalone, "tsconfig.json"), {
    compilerOptions: {
      ...shared,
      module: "NodeNext",
      lib: ["ES2023"],
      types: [],
    },
    files: ["index.ts"],
  })
  run(
    process.execPath,
    [join(consumer, "node_modules/typescript/bin/tsc"), "-p", "."],
    standalone
  )
  run(process.execPath, ["index.js"], standalone)
  console.log(
    "The packed headless DOM entry also works without core or DOM lib types."
  )
  const releaseTarballs = process.env.TS0_RELEASE_TARBALLS
  if (releaseTarballs) {
    mkdirSync(releaseTarballs, { recursive: true })
    for (const filename of readdirSync(temp)) {
      if (filename.endsWith(".tgz")) {
        copyFileSync(join(temp, filename), join(releaseTarballs, filename))
      }
    }
  }
} finally {
  rmSync(temp, { recursive: true, force: true })
}

async function verifyRuntime(outDir) {
  const load = (name) => import(new URL(`${outDir}/${name}.js`, consumerUrl))
  const { h, renderToString, core, ts0, createDomScope, createHeadlessDriver } =
    await import(new URL("runtime.mjs", consumerUrl))
  const { compile } = core

  deepEqual(ts0, core)
  equal((await load("runtime-entry")).result, 42)
  equal((await load("root-core")).priority, 100)
  equal((await load("core")).result, 10)
  await (await load("core-durable")).verifyDurable(compile)
  const source = await load("core-source")
  equal(source.ready, "export const View = () => <Later />\nconst a = 1")
  deepEqual(source.tree, { type: "skeleton", props: {}, children: [] })
  const { bindExport } = await load("core-bind")
  equal(bindExport(compile("export const run = () => 10"), "run", Number)(), 10)

  const { hostIdentity, engineIdentity } = await load("boundary-identity")
  equal(hostIdentity, false)
  equal(engineIdentity, true)

  const { Approval } = await load("root-react")
  ok(
    renderToString(h(Approval, { id: 42, onApprove() {} })).includes(
      "Approve request"
    )
  )
  ok(renderToString((await load("react")).element).includes("Approve"))
  equal((await load("react-ssr")).initialEntries.length, 1)
  const { Preview: UiSdkPreview } = await load("ui-sdk")
  ok(
    renderToString(
      h(UiSdkPreview, {
        source: "export const View = () => <Button>Save</Button>",
      })
    ).includes(">Save</button>")
  )
  equal((await load("dom")).snapshot.attrs["data-compact"], true)

  const driver = createHeadlessDriver()
  const row = driver.createNode({ width: 640 })
  const scope = createDomScope(driver, {
    slots: {},
    validateState: (value) => value,
    validateEffect: (value) => value,
    intentKind: () => "",
  })
  scope.attach("row", row, { read: true, focus: true })
  const reveal = compile(readFileSync(join(consumer, "guest/dom.ts"), "utf8"), {
    imports: { "@ts0/dom/guest": scope.imports },
  })
  const revision = scope.run(
    { kind: "user-event" },
    () => ({
      state: reveal.call("reveal", ["row"]),
      effects: [],
    }),
    () => ({})
  )
  scope.flush(revision)
  equal(revision.state.width, 640)
  equal(driver.focusedNode, row)
  scope.dispose()

  const { Preview } = await load("style-react")
  ok(
    renderToString(
      h(Preview, { authored: "background-color:tomato;width:120px" })
    ).includes('style="background-color:tomato;width:120px"')
  )
  const { paintPreview } = await load("style-vanilla")
  let attribute
  paintPreview({
    setAttribute: (...args) => {
      attribute = args
    },
  })
  deepEqual(attribute, ["style", "background-color:tomato;width:120px"])
  equal((await load("style-policy")).style, "color:red")
  deepEqual(await (await load("ai-tools")).checkAdapters(), [
    42,
    "UNKNOWN_IDENTIFIER",
    true,
    true,
  ])
}
