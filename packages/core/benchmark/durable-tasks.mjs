import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { threadCpuUsage } from "node:process"
import { gzipSync } from "node:zlib"
import { build } from "esbuild"

const baseline = process.argv[2]
assert(baseline, "Pass a built main checkout as the first argument.")
const root = new URL("../../../", import.meta.url)
const core = (tree, file) => new URL(`./packages/core/${file}`, tree)
const base = pathToFileURL(resolve(baseline) + "/")
const main = await import(core(base, "dist/index.js"))
const pilot = await import(core(root, "dist/index.js"))
const { compileAsync } = await import(core(root, "dist/async.js"))
const { createRun, runDurable } = await import(core(root, "dist/durable.js"))
assert.deepEqual(Object.keys(pilot), Object.keys(main))

const runs = 60
function median(values) {
  const ordered = [...values].sort((a, b) => a - b)
  return (ordered[runs / 2 - 1] + ordered[runs / 2]) / 2
}
const cpu = (since) => {
  const { user, system } = threadCpuUsage(since)
  return user + system
}

function syncSample(program, args, iterations) {
  const start = threadCpuUsage()
  for (let i = 0; i < iterations; i++) {
    program.call("run", args)
  }
  return cpu(start) / iterations
}

const sync = {}
for (const [name, source, args, iterations] of [
  [
    "reduce",
    "export function run(xs: number[]) { return xs.reduce((sum, n) => sum + n, 0) }",
    [Array.from({ length: 1_000 }, (_, i) => i)],
    80,
  ],
  [
    "jsx",
    "export function run(name: string) { return <card title={name}><text>Hello {name}</text></card> }",
    ["Sam"],
    1_000,
  ],
]) {
  const programs = [main, pilot].map(({ compile }) =>
    compile(source, { jsx: name === "jsx" })
  )
  const reference = programs[0].callWithMetrics("run", args)
  assert.deepEqual(programs[1].callWithMetrics("run", args), reference)
  const samples = [[], []]
  for (let i = -10; i < runs; i++) {
    for (const index of i % 2 === 0 ? [0, 1] : [1, 0]) {
      const elapsed = syncSample(programs[index], args, iterations)
      if (i >= 0) {
        samples[index].push(elapsed)
      }
    }
  }
  sync[name] = {
    mainCpuUs: median(samples[0]),
    pilotCpuUs: median(samples[1]),
    metrics: reference.metrics,
  }
}

function journalFixture(count) {
  const input = [Array.from({ length: count }, (_, i) => i)]
  const source = `import { next } from "tools"; export async function run(xs) {
    let count = 0
    for (const x of xs) { const result = await next(x); count = count + result }
    return count
  }`
  const task = compileAsync(source, {
    effects: {
      tools: {
        async next(_ctx, n) {
          return n + 1
        },
      },
    },
  })
  const identity = { runId: "benchmark", scope: "benchmark:v1" }
  const initial = createRun(task, "run", input, identity)
  const run = (journal, records) =>
    runDurable(task, {
      ...identity,
      journal,
      append: async ({ record }) => {
        if (records) {
          records.push(record)
        }
        return true
      },
    })
  const memory = () => task.call("run", input)
  const withMetrics = () => task.callWithMetrics("run", input)
  return { initial, run, memory, withMetrics }
}

const tasks = []
for (const effects of [20, 100, 500]) {
  const { initial, run, memory, withMetrics } = journalFixture(effects)
  const records = JSON.parse(initial)
  const live = await run(initial, records)
  assert.equal(live.status, "done")
  const histories = [
    initial,
    JSON.stringify(records.slice(0, effects / 2 + 1)),
    JSON.stringify(records.slice(0, -1)),
  ]
  for (const history of histories) {
    assert.deepEqual(await run(history), live)
  }
  assert.deepEqual(await withMetrics(), {
    value: live.value,
    metrics: live.metrics,
  })
  const variants = [memory, ...histories.map((history) => () => run(history))]
  const samples = variants.map(() => [])
  const iterations = 10
  for (let i = -10; i < runs; i++) {
    for (let j = 0; j < variants.length; j++) {
      const index = (i + runs + j) % variants.length
      const start = threadCpuUsage()
      for (let repetition = 0; repetition < iterations; repetition++) {
        await variants[index]()
      }
      const elapsed = cpu(start) / iterations
      if (i >= 0) {
        samples[index].push(elapsed)
      }
    }
  }
  tasks.push({
    effects,
    memoryCpuUs: median(samples[0]),
    liveCpuUs: median(samples[1]),
    halfReplayCpuUs: median(samples[2]),
    fullReplayCpuUs: median(samples[3]),
    entryBytes:
      (Buffer.byteLength(histories[2]) - Buffer.byteLength(initial)) / effects,
    fullJournalBytes: Buffer.byteLength(JSON.stringify(records)),
    metrics: live.metrics,
  })
}

const settings = {
  bundle: true,
  minify: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  write: false,
  metafile: true,
}
async function packageSize(directory, entry = "index.js") {
  const { outputFiles, metafile } = await build({
    ...settings,
    entryPoints: [entry],
    absWorkingDir: directory,
  })
  const paths = Object.keys(metafile.inputs)
  const gzip = (data) => gzipSync(data, { level: 9 }).length
  const files = await Promise.all(
    paths.map(async (file) => {
      const data = await readFile(join(directory, file))
      return {
        file,
        imports: metafile.inputs[file].imports
          .filter(({ external }) => !external)
          .map(({ path }) => path),
        raw: data.length,
        gzip: gzip(data),
      }
    })
  )
  const depth = (file) =>
    Math.max(
      0,
      ...metafile.inputs[file].imports
        .filter(({ external }) => !external)
        .map(({ path }) => 1 + depth(path))
    )
  if (entry === "async.js") {
    for (const file of paths) {
      assert(
        !/JOURNAL_/.test(await readFile(join(directory, file), "utf8")),
        file
      )
    }
  }
  return {
    raw: outputFiles[0].contents.length,
    gzip: gzip(outputFiles[0].contents),
    directFiles: files,
    directDepth: depth(entry),
    directGzip: files.reduce((total, file) => total + file.gzip, 0),
  }
}

const pilotDist = fileURLToPath(core(root, "dist/"))
const [mainSize, pilotSize, asyncSize, durableSize] = await Promise.all([
  packageSize(fileURLToPath(core(base, "dist/"))),
  packageSize(pilotDist),
  packageSize(pilotDist, "async.js"),
  packageSize(pilotDist, "durable.js"),
])

console.log(
  JSON.stringify(
    {
      node: process.version,
      runs,
      sync,
      tasks,
      packedSyncConsumer: {
        main: mainSize,
        pilot: pilotSize,
      },
      directAsync: asyncSize,
      directDurable: durableSize,
    },
    null,
    2
  )
)
