import assert from "node:assert/strict"
import { readFileSync, writeFileSync } from "node:fs"
import { arch, cpus, release, type } from "node:os"
import { fileURLToPath } from "node:url"
import { gzipSync } from "node:zlib"
import { a2uiOutput } from "@ts0-spike/a2ui/prompts"
import { compileTsxView } from "@ts0/react"
import { build } from "esbuild"
import { chromium } from "playwright"
import { renderToStaticMarkup } from "react-dom/server"
import { catalog, renderIncidents } from "./ts0-host.ts"
import { inputFingerprint, measuredVersions } from "./measurement-inputs.mjs"
import { builtTs0 } from "./built-ts0.mjs"
import { admitJson, renderJson } from "./json-render-host.mjs"
import { tokenMetrics } from "./token-metrics.mjs"

const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8")
const incidents = JSON.parse(read("./fixtures.json"))
const guest = read("./incidents.tsx.txt").trim()
const spec = read("./incidents.json").trim()
const reducerSource = read("./threshold.tsx.txt").trim()
const actionsSource = read("./threshold.json").trim()

function admitTs0() {
  const view = compileTsxView(guest, { catalog })
  return view.render(incidents)
}

function renderTs0Page() {
  return renderToStaticMarkup(renderIncidents(guest, incidents))
}

function renderJsonPage() {
  return renderToStaticMarkup(renderJson(admitJson(spec), incidents))
}

const expected =
  "<section><p>2 open</p><ul><li>API outage · severity 3 · 11 min</li><li>Queue delay · severity 1 · 3 min</li></ul></section>"
assert.equal(renderTs0Page(), expected)
assert.equal(renderJsonPage(), expected)

const wrongTitle = {
  ...incidents,
  incidents: incidents.incidents.map((incident) => ({
    ...incident,
    title: 42,
  })),
}
assert.throws(() => renderIncidents(guest, wrongTitle), /title/)
assert.throws(
  () => renderToStaticMarkup(renderJson(admitJson(spec), wrongTitle)),
  /title/
)

await assert.rejects(
  import("@ts0-spike/a2ui/host"),
  /HTMLElement is not defined/
)

async function measureInChromium() {
  const { outputFiles } = await build({
    entryPoints: [
      fileURLToPath(new URL("./browser-measurements.mjs", import.meta.url)),
    ],
    bundle: true,
    minify: true,
    format: "iife",
    globalName: "benchmark",
    platform: "browser",
    target: "es2022",
    alias: builtTs0,
    write: false,
  })
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    const errors = []
    page.on("pageerror", (error) => errors.push(error.message))
    await page.route("https://benchmark.test/**", (route) =>
      new URL(route.request().url()).pathname === "/benchmark.js"
        ? route.fulfill({
            contentType: "text/javascript",
            body: outputFiles[0].text,
          })
        : route.fulfill({
            contentType: "text/html",
            headers: {
              "Cross-Origin-Opener-Policy": "same-origin",
              "Cross-Origin-Embedder-Policy": "require-corp",
            },
            body: '<div id="app"></div><script src="/benchmark.js"></script>',
          })
    )
    await page.goto("https://benchmark.test/")
    assert(await page.evaluate(() => crossOriginIsolated))
    assert.deepEqual(errors, [], "Chromium benchmark bundle failed to load")
    const measurements = await page.evaluate(
      (input) => benchmark.measure(input),
      {
        fixtures: incidents,
        examples: {
          list: { tsx: guest, spec, a2ui: a2uiOutput("list") },
          control: {
            tsx: reducerSource,
            spec: actionsSource,
            a2ui: a2uiOutput("control"),
          },
        },
        expected: {
          list: expected,
          control:
            '<section><output>1</output><button type="button">Raise</button><button type="button">Toggle escalation</button><button type="button">Reset</button></section>',
        },
      }
    )
    assert.deepEqual(errors, [])
    return { measurements, browser: `Chromium ${browser.version()}` }
  } finally {
    await browser.close()
  }
}

const warmup = 500
const samples = 2000

function timings(left, right) {
  const operations = [left, right]
  const durations = [[], []]
  for (let i = 0; i < warmup + samples; i++) {
    for (const index of [i % 2, 1 - (i % 2)]) {
      const start = process.hrtime.bigint()
      operations[index]()
      const elapsed = Number(process.hrtime.bigint() - start) / 1000
      if (i >= warmup) {
        durations[index].push(elapsed)
      }
    }
  }
  return durations.map((values) => {
    values.sort((a, b) => a - b)
    const at = (p) => Math.round(values[Math.ceil(samples * p) - 1] * 100) / 100
    return { value: at(0.5), p95: at(0.95), samples }
  })
}

async function browserBytes(contents, directory = ".") {
  const result = await build({
    stdin: {
      contents,
      resolveDir: fileURLToPath(new URL(directory, import.meta.url)),
    },
    bundle: true,
    minify: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    external: ["react", "react-dom"],
    alias: builtTs0,
    write: false,
  })
  const { contents: js } = result.outputFiles[0]
  return { raw: js.byteLength, gzip: gzipSync(js, { level: 9 }).byteLength }
}

const [ts0Bytes, jsonBytes, a2uiBytes] = await Promise.all([
  browserBytes(
    'export { compileTsxView, defineCatalog, prop, Ts0View } from "@ts0/react"'
  ),
  browserBytes(`
    export { createStateStore, defineCatalog, validateSpec } from "@json-render/core"
    export { defineRegistry, JSONUIProvider, Renderer } from "@json-render/react"
    export { schema } from "@json-render/react/schema"
    export { number, strictObject, string } from "zod"
  `),
  browserBytes(
    `
    export { A2uiSurface, createComponentImplementation } from "@a2ui/react"
    export { Catalog, MessageProcessor, createFunctionImplementation } from "@a2ui/web_core"
    export { ActionSchema, childList, dynamicNumber, dynamicString } from "@a2ui/web_core/v1_0"
    export { object } from "zod"
  `,
    "../a2ui/"
  ),
])

function metric(id, label, unit, method, ...results) {
  return {
    id,
    label,
    unit,
    better: "lower",
    method,
    values: results.map((result, index) => ({
      subject: index === 0 ? "ts0" : "alternative",
      label: ["ts0", "json-render", "A2UI"][index],
      ...(typeof result === "number" ? { value: result } : result),
    })),
  }
}

const lines = (file) =>
  read(file)
    .split("\n")
    .filter((line) => line.trim() && !line.startsWith("export ")).length
const sizeMethod =
  "Tree-shaken view, catalog and React adapter entry points. esbuild minified browser ESM, ES2022. React and React DOM external."
const { measurements, browser } = await measureInChromium()
const browserMethod =
  "Input text to matching rendered content via a fresh React mount in a warm Chromium page. Includes payload validation, app logic and synchronous React commit. Excludes bundle loading, paint and interaction."

const results = {
  slug: "json-render",
  measuredAt: new Date().toISOString().slice(0, 10),
  environment: {
    os: `${type()} ${release()}`,
    cpu: `${cpus()[0].model} (${arch()})`,
    node: process.version,
    browser,
  },
  versions: measuredVersions(),
  inputsSha256: inputFingerprint(),
  metrics: [
    metric(
      "bundle-gzip",
      "Browser bundle with React renderer, gzip",
      "bytes",
      `${sizeMethod} gzip level 9.`,
      ts0Bytes.gzip,
      jsonBytes.gzip,
      a2uiBytes.gzip
    ),
    metric(
      "bundle-raw",
      "Browser bundle with React renderer, raw",
      "bytes",
      sizeMethod,
      ts0Bytes.raw,
      jsonBytes.raw,
      a2uiBytes.raw
    ),
    metric(
      "filtered-list-app-logic",
      "Logic the app must add · filtered list",
      "lines",
      "Nonblank source lines for filtering, sorting, counting and computing elapsed minutes. Shared catalog, rendering and module exports are excluded.",
      0,
      lines("./incident-extensions.mjs"),
      lines("../a2ui/filtered-list-logic.mjs")
    ),
    metric(
      "validated-view",
      "Validate the model output · filtered list",
      "us",
      "Parse JSON and validate its structure and catalog references, or compile and run TSX and validate its component tree. Warm Node 24 process. JSON expressions and app logic run during rendering.",
      ...timings(admitTs0, () => admitJson(spec))
    ),
    metric(
      "server-html",
      "Render to server HTML · filtered list",
      "us",
      "Input text to identical React server HTML including validation of concrete component props on both paths. Warm Node process. The pinned A2UI React entry requires HTMLElement at import, so server HTML is unavailable for that renderer.",
      ...timings(renderTs0Page, renderJsonPage)
    ),
    metric(
      "stateful-control-app-logic",
      "Logic the app must add · stateful control",
      "lines",
      "Nonblank custom action source lines. json-render uses built-in setState for toggle and reset. A2UI dispatches three app-handled events. Shared catalog, rendering and module exports are excluded.",
      0,
      lines("./threshold-extension.mjs"),
      lines("../a2ui/stateful-control-logic.mjs")
    ),
    metric(
      "filtered-list-browser-render",
      "Validate and render in Chromium · filtered list",
      "us",
      browserMethod,
      ...measurements.list
    ),
    metric(
      "stateful-control-browser-render",
      "Validate and render in Chromium · stateful control",
      "us",
      browserMethod,
      ...measurements.control
    ),
    ...tokenMetrics(),
  ],
}
writeFileSync(
  new URL("./results.json", import.meta.url),
  JSON.stringify(results, null, 2) + "\n"
)
console.log(JSON.stringify(results, null, 2))
