import { execFileSync } from "node:child_process"
import { readFile, writeFile } from "node:fs/promises"
import { cpus, version } from "node:os"
import { fileURLToPath } from "node:url"
import { gzipSync } from "node:zlib"
import { build, version as esbuildVersion } from "esbuild"
import { chromium } from "playwright"
import { formatComparisonResults } from "./results-format.mjs"

const root = new URL("./", import.meta.url)
const coreEntry = "./node_modules/@ts0/core/dist/index.js"
const bundleSettings = {
  absWorkingDir: fileURLToPath(root),
  bundle: true,
  minify: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  // JS-Interpreter's optional Node RegExp fallback. Chromium uses Web Workers.
  external: ["vm"],
  write: false,
}

async function bundle(input) {
  const { outputFiles } = await build({ ...bundleSettings, ...input })
  return outputFiles[0].contents
}

async function sizes() {
  const entries = [
    ["ts0", "ts0", { entryPoints: [coreEntry] }],
    ["alternative", "Sval", 'export { default } from "sval"'],
    [
      "alternative",
      "JS-Interpreter",
      'export { default } from "js-interpreter/lib/js-interpreter.min.js"',
    ],
    ["alternative", "Sucrase", 'export { transform } from "sucrase"'],
    [
      "alternative",
      "Sval + Sucrase",
      'export { default } from "sval"; export { transform } from "sucrase"',
    ],
    [
      "alternative",
      "JS-Interpreter + Sucrase",
      'export { default } from "js-interpreter/lib/js-interpreter.min.js"; export { transform } from "sucrase"',
    ],
  ]
  const values = await Promise.all(
    entries.map(async ([subject, label, input]) => {
      const code = await bundle(
        typeof input === "string"
          ? { stdin: { contents: input, resolveDir: fileURLToPath(root) } }
          : input
      )
      return {
        subject,
        label,
        raw: code.byteLength,
        gzip: gzipSync(code, { level: 9 }).byteLength,
      }
    })
  )

  const method =
    "esbuild minify, browser ESM, ES2022; includes bundled parsers."
  return [
    {
      id: "bundle-gzip",
      label: "Browser bundle, gzip",
      unit: "bytes",
      better: "lower",
      method: `${method} Gzip level 9.`,
      values: values.map(({ subject, label, gzip }) => ({
        subject,
        label,
        value: gzip,
      })),
    },
    {
      id: "bundle-raw",
      label: "Browser bundle before compression",
      unit: "bytes",
      better: "lower",
      method,
      values: values.map(({ subject, label, raw }) => ({
        subject,
        label,
        value: raw,
      })),
    },
  ]
}

async function runInBrowser() {
  const modules = new Map(
    await Promise.all(
      ["measure.mjs", "probe-worker.mjs", "isolation-worker.mjs"].map(
        async (name) => [`/${name}`, await bundle({ entryPoints: [name] })]
      )
    )
  )
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    const isolationHeaders = {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    }
    await page.context().route("https://spike.test/**", async (route) => {
      const { pathname } = new URL(route.request().url())
      const contents = modules.get(pathname)
      if (contents) {
        await route.fulfill({
          contentType: "text/javascript",
          headers: isolationHeaders,
          body: Buffer.from(contents),
        })
      } else {
        await route.fulfill({
          contentType: "text/html",
          headers: isolationHeaders,
          body: "<!doctype html><title>ts0 interpreter benchmark</title>",
        })
      }
    })
    await page.goto("https://spike.test/")
    const report = await page.evaluate(async () => {
      if (!crossOriginIsolated) {
        throw new Error("The measurement page requires high-resolution timing.")
      }
      const { run } = await import("/measure.mjs")
      return run()
    })
    return { ...report, browser: `Chromium ${browser.version()}` }
  } finally {
    await browser.close()
  }
}

async function packageVersion(name) {
  const url = new URL(`node_modules/${name}/package.json`, root)
  return JSON.parse(await readFile(url, "utf8")).version
}

const date = new Date().toISOString().slice(0, 10)
const packageNames = ["@ts0/core", "sval", "js-interpreter", "sucrase"]
const versions = Object.fromEntries(
  await Promise.all(
    packageNames.map(async (name) => [name, await packageVersion(name)])
  )
)
const bundleMetrics = await sizes()
const { browser, metrics, probes } = await runInBrowser()
const report = {
  slug: "js-interpreters",
  measuredAt: date,
  environment: {
    os:
      process.platform === "darwin"
        ? `macOS ${execFileSync("sw_vers", ["-productVersion"], { encoding: "utf8" }).trim()}`
        : version(),
    cpu: cpus()[0].model,
    node: process.version,
    browser,
  },
  versions: { ...versions, esbuild: esbuildVersion },
  metrics: [...bundleMetrics, ...metrics],
  probes,
}
const json = JSON.stringify(formatComparisonResults(report), null, 2) + "\n"
await writeFile(new URL("results.json", root), json)
console.log("Wrote spikes/js-interpreters/results.json")
