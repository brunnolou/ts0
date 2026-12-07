import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { randomBytes, randomUUID } from "node:crypto"
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { cpus, tmpdir, version } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { gzipSync } from "node:zlib"
import { build } from "esbuild"
import { createRunner, getHostFunctionContext } from "run"
import { compile } from "../../packages/core/dist/index.js"
import { compileAsync } from "../../packages/core/dist/async.js"
import { createRun, runDurable } from "../../packages/core/dist/durable.js"
import { endlessLoop, runProbes } from "./probes.mjs"
import {
  checkSummary,
  completed,
  customerId,
  effects,
  runSource,
  tools,
  ts0Source,
} from "./workload.mjs"

const directory = fileURLToPath(new URL(".", import.meta.url))
const core = new URL("../../packages/core/", import.meta.url)
const runPackage = new URL(import.meta.resolve("run/package.json"))
const versions = {
  "@ts0/core": JSON.parse(readFileSync(new URL("package.json", core))).version,
  run: JSON.parse(readFileSync(runPackage)).version,
  esbuild: JSON.parse(
    readFileSync(new URL(import.meta.resolve("esbuild/package.json")))
  ).version,
}
const runner = createRunner({ continuationSecret: randomBytes(32) })
const syncRunner = createRunner({ syncHostFunctions: { tools } })
const regularRun = { source: runSource(), hostFunctions: { tools } }
const syncRun = { source: runSource({ sync: true }) }
const regularTs0Source = ts0Source()
const cached = compileAsync(regularTs0Source, { effects })
const sync = compile(ts0Source({ sync: true }), { imports: { tools } })
const invocations = {
  ts0: () => cached.call("summarize", [customerId]),
  alternative: async () => completed(await runner.run(regularRun)),
}
const labels = { ts0: "ts0", alternative: "Run" }

function distribution(values) {
  const sorted = values.toSorted((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  const median =
    sorted.length % 2 === 0
      ? (sorted[middle - 1] + sorted[middle]) / 2
      : sorted[middle]
  return {
    value: Number(median.toPrecision(5)),
    p95: Number(sorted[Math.ceil(sorted.length * 0.95) - 1].toPrecision(5)),
    samples: sorted.length,
  }
}

async function sample(operations, count, warmups = 0) {
  const subjects = Object.keys(operations)
  const values = Object.fromEntries(subjects.map((subject) => [subject, []]))
  for (let round = 0; round < warmups + count; round++) {
    for (let index = 0; index < subjects.length; index++) {
      const subject = subjects[(round + index) % subjects.length]
      const value = await operations[subject]()
      if (round >= warmups) {
        values[subject].push(value)
      }
    }
  }
  return values
}

function metric(id, label, unit, method, values, names = labels) {
  const timed = unit === "ms" || unit === "us" || unit === "per-second"
  return {
    id,
    label,
    unit,
    better: unit === "per-second" ? "higher" : "lower",
    method,
    values: Object.entries(values).map(([subject, samples]) => ({
      subject,
      label: names[subject],
      ...(Array.isArray(samples)
        ? timed
          ? distribution(samples)
          : { value: Math.round(distribution(samples).value) }
        : { value: samples }),
    })),
  }
}

function cold(subject) {
  return new Promise((resolve, reject) => {
    const start = performance.now()
    const child = spawn(
      process.execPath,
      [join(directory, "cold.mjs"), subject],
      {
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 10_000,
      }
    )
    let ms
    let stdout = ""
    let stderr = ""
    child.stdout.on("data", (chunk) => {
      ms ??= performance.now() - start
      stdout += chunk
    })
    child.stderr.on("data", (chunk) => {
      stderr += chunk
    })
    child.once("error", reject)
    child.once("close", (code) => {
      if (code === 0 && stdout === "ok\n") {
        resolve(ms)
      } else {
        reject(
          new Error(`${subject} cold process exited with ${code}: ${stderr}`)
        )
      }
    })
  })
}

function time(operation, validate = () => {}) {
  return async () => {
    const start = performance.now()
    const value = operation()
    const result = value instanceof Promise ? await value : value
    const ms = performance.now() - start
    validate(result)
    return ms
  }
}

function hostRoundTrips() {
  const calls = 128
  const items = "1,".repeat(calls)
  const body = (prefix) => `
    const items = [${items}]
    await ${prefix}mark()
    for (const item of items) {
      await ${prefix}getQuote("order-1")
    }
    await ${prefix}mark()
  `
  let times = []
  const mark = () => {
    times.push(performance.now())
  }
  const program = compileAsync(
    `
    import { mark, getQuote } from "tools"
    export async function probe() { ${body("")} }
  `,
    { effects: { tools: { mark, getQuote: effects.tools.getQuote } } }
  )
  const input = {
    source: body("tools."),
    hostFunctions: { tools: { mark, getQuote: tools.getQuote } },
  }
  const perCall = (invoke) => async () => {
    times = []
    await invoke()
    assert.equal(times.length, 2)
    return ((times[1] - times[0]) * 1000) / calls
  }
  return {
    ts0: perCall(() => program.call("probe")),
    alternative: perCall(() => runner.run(input)),
  }
}

function throughput(invoke, lanes) {
  const calls = 64
  return async () => {
    const start = performance.now()
    const results = await Promise.all(
      Array.from({ length: lanes }, async () => {
        let value
        for (let i = 0; i < calls / lanes; i++) {
          value = await invoke()
        }
        return value
      })
    )
    const rate = (calls * 1000) / (performance.now() - start)
    results.forEach((value) => checkSummary(value))
    return rate
  }
}

const approvalSource = runSource({ approval: true })
const taskSource = ts0Source({ approval: true })
const scope = `spike:approval:node-${process.versions.node}`

async function ts0Approval() {
  const identity = { runId: randomUUID(), scope }
  let approved = false
  let reads = 0
  let approvalKey
  const program = compileAsync(taskSource, {
    effects: {
      tools: {
        listOrders(context, id) {
          reads++
          return effects.tools.listOrders(context, id)
        },
        getQuote(context, id) {
          reads++
          return effects.tools.getQuote(context, id)
        },
        approve(context, cents) {
          assert.equal(cents, 6465)
          if (!approved) {
            approvalKey = context.key
            return context.pending
          }
          assert.equal(context.key, approvalKey)
          return approved
        },
      },
    },
  })
  const start = performance.now()
  const initial = createRun(program, "summarize", [customerId], identity)
  const records = JSON.parse(initial)
  const append = async ({ runId, expectedPosition, record }) => {
    assert.equal(runId, identity.runId)
    assert.equal(expectedPosition, records.length - 1)
    records.push(record)
    return true
  }
  const suspended = await runDurable(program, {
    ...identity,
    journal: initial,
    append,
  })
  const journal = JSON.stringify(records)
  const suspendMs = performance.now() - start
  assert.equal(suspended.status, "suspended")
  assert.equal(suspended.key, approvalKey)
  assert.equal(reads, 4)
  approved = true
  const wake = performance.now()
  const resumed = await runDurable(program, { ...identity, journal, append })
  const resumeMs = performance.now() - wake
  assert.equal(resumed.status, "done")
  checkSummary(resumed.value, true)
  assert.equal(reads, 4)
  return { suspendMs, resumeMs, bytes: Buffer.byteLength(journal) }
}

async function runApproval() {
  let reads = 0
  const input = {
    source: approvalSource,
    hostFunctions: {
      tools: {
        listOrders(id) {
          reads++
          return tools.listOrders(id)
        },
        getQuote(id) {
          reads++
          return tools.getQuote(id)
        },
        approve(totalCents) {
          assert.equal(totalCents, 6465)
          const context = getHostFunctionContext()
          if (context.resume === undefined) {
            context.interrupt({ kind: "approval", totalCents })
          }
          return context.resume.resolution === true
        },
      },
    },
  }
  const start = performance.now()
  const suspended = await runner.run(input)
  const suspendMs = performance.now() - start
  assert.equal(suspended.status, "interrupted")
  assert.equal(reads, 4)
  const [{ id }] = suspended.interruptions
  const wake = performance.now()
  const resumed = await runner.run({
    ...input,
    continuation: suspended.continuation,
    resolutions: [{ interruptionId: id, value: true }],
  })
  const resumeMs = performance.now() - wake
  checkSummary(completed(resumed), true)
  assert.equal(reads, 4)
  return {
    suspendMs,
    resumeMs,
    bytes: Buffer.byteLength(suspended.continuation),
  }
}

function logicalBytes(path) {
  const stat = statSync(path)
  if (!stat.isDirectory()) {
    return stat.size
  }
  return readdirSync(path).reduce(
    (total, entry) => total + logicalBytes(join(path, entry)),
    0
  )
}

function installedBytes() {
  const temporary = mkdtempSync(join(tmpdir(), "ts0-run-footprint-"))
  try {
    const { filename } = JSON.parse(
      execFileSync(
        "pnpm",
        [
          "--config.ignore-scripts=true",
          "--filter",
          "@ts0/core",
          "pack",
          "--json",
          "--pack-destination",
          temporary,
        ],
        { cwd: directory, encoding: "utf8" }
      )
    )
    execFileSync("tar", ["-xzf", filename, "-C", temporary])
    const ts0 = join(temporary, "package")
    const runtime = fileURLToPath(new URL(".", runPackage))
    for (const dir of [ts0, runtime]) {
      const pkg = JSON.parse(readFileSync(join(dir, "package.json")))
      assert.deepEqual(
        pkg.dependencies ?? {},
        {},
        "Update the package tree count for new runtime dependencies"
      )
    }
    return { ts0: logicalBytes(ts0), alternative: logicalBytes(runtime) }
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
}

async function browserBundle() {
  const settings = {
    absWorkingDir: directory,
    bundle: true,
    minify: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    write: false,
    logLevel: "silent",
  }
  const {
    outputFiles: [{ contents }],
  } = await build({
    ...settings,
    entryPoints: [fileURLToPath(new URL("dist/index.js", core))],
  })
  const raw = contents.byteLength
  const gzip = gzipSync(contents, { level: 9 }).byteLength
  try {
    await build({
      ...settings,
      stdin: { resolveDir: directory, contents: 'export { run } from "run"' },
    })
  } catch (error) {
    const imports = new Set(
      error.errors.flatMap(({ text }) => text.match(/node:[\w/]+/g) ?? [])
    )
    assert.ok(imports.has("node:worker_threads"))
    return {
      id: "browser-bundle",
      label: "Bundle for a browser",
      ts0: `esbuild produces ${raw} bytes of minified ES2022 ESM and ${gzip} bytes at gzip-9. The bundle contains JavaScript only.`,
      alternative: `esbuild cannot resolve Node built-ins (${[...imports].sort().join(", ")}). Run requires Node worker APIs beyond the Web APIs in browsers and web-only edge runtimes.`,
    }
  }
  throw new Error(
    "Run now bundles for the browser. Review the browser comparison."
  )
}

assert.equal(
  process.versions.node.split(".")[0],
  "24",
  "Use Node 24 for the spike"
)
const installed = installedBytes()
const bundle = await browserBundle()
const coldSamples = await sample(
  { ts0: () => cold("ts0"), alternative: () => cold("alternative") },
  24,
  2
)
const warmed = await sample(
  {
    ts0: time(invocations.ts0, checkSummary),
    fresh: time(
      () =>
        compileAsync(regularTs0Source, { effects }).call("summarize", [
          customerId,
        ]),
      checkSummary
    ),
    sync: time(() => sync.call("summarize", [customerId]), checkSummary),
    syncAlternative: time(
      async () => completed(await syncRunner.run(syncRun)),
      checkSummary
    ),
    alternative: time(invocations.alternative, checkSummary),
  },
  240,
  32
)
const bridge = await sample(hostRoundTrips(), 60, 12)
const rates = []
for (const lanes of [1, 8]) {
  rates.push(
    await sample(
      {
        ts0: throughput(invocations.ts0, lanes),
        alternative: throughput(invocations.alternative, lanes),
      },
      20,
      4
    )
  )
}
const approval = await sample(
  { ts0: ts0Approval, alternative: runApproval },
  60,
  12
)
const projection = (key) => ({
  ts0: approval.ts0.map((value) => value[key]),
  alternative: approval.alternative.map((value) => value[key]),
})
const loops = endlessLoop(runner)
const loopSamples = await sample(
  { ts0: time(loops.ts0), alternative: time(loops.alternative) },
  24,
  4
)
const probes = [
  bundle,
  ...(await runProbes(runner)),
  {
    id: "approval-replay",
    label: "Resume after approval",
    ts0: "The pending effect resumed with the same stable key and replayed all four recorded reads.",
    alternative:
      "A signed continuation resolved the interruption by ID and replayed all four recorded reads.",
  },
]

const metrics = [
  metric(
    "installed-bytes",
    "Installed package size",
    "bytes",
    "Sum of unpacked regular file lengths in the ts0 publish tarball and installed Run package. Node 24 supplies native type stripping, so Run's optional TypeScript peer is outside this count.",
    installed
  ),
  metric(
    "cold-start",
    "Get the first result from a new Node process",
    "ms",
    "Parent spawn to first stdout byte after the checked order summary. Each sample starts a new Node process.",
    coldSamples
  ),
  metric(
    "warm-invocation",
    "Run a tool program, warm",
    "ms",
    "ts0 reuses a compiled task. Run reuses a warm worker and creates a fresh QuickJS context.",
    { ts0: warmed.ts0, alternative: warmed.alternative }
  ),
  metric(
    "warm-fresh",
    "Compile and run the tool program, warm",
    "ms",
    "ts0 compiles the source and calls the new task each time. Run runs the same source in a fresh QuickJS context in a warm worker.",
    { ts0: warmed.fresh, alternative: warmed.alternative }
  ),
  metric(
    "warm-sync",
    "Run with synchronous host functions, warm",
    "ms",
    "Same CPU-only host functions and summary. ts0 uses a compiled rule with imports. Run uses syncHostFunctions in a fresh QuickJS context in a warm worker.",
    { ts0: warmed.sync, alternative: warmed.syncAlternative }
  ),
  metric(
    "host-round-trip",
    "One host function call",
    "us",
    "Host clock delta between two marker effects around 128 calls to the same host function, divided by 128. Includes guest loop and one marker round trip. Excludes compilation and context startup.",
    bridge
  ),
  metric(
    "throughput-sequential",
    "Tool programs per second, one caller",
    "per-second",
    "Order summaries per second across 64 invocations in each batch, one caller at a time.",
    rates[0]
  ),
  metric(
    "throughput-concurrent",
    "Tool programs per second, eight callers",
    "per-second",
    "Order summaries per second across 64 invocations in each batch, eight callers with at most one outstanding invocation each.",
    rates[1]
  ),
  metric(
    "suspend",
    "Pause for approval",
    "ms",
    "Run to an in-process checkpoint with the source compiled ahead for ts0. The sample includes creating and serializing the journal or producing the signed token.",
    projection("suspendMs")
  ),
  metric(
    "resume",
    "Resume after approval",
    "ms",
    "Warm activation from a saved journal or signed token to the final result with approval resolved. No storage I/O.",
    projection("resumeMs")
  ),
  metric(
    "checkpoint-bytes",
    "Saved state while paused",
    "bytes",
    "Median UTF-8 bytes at suspension. Compact ts0 journal text or Run's signed continuation token. Excludes separate approval inbox metadata.",
    projection("bytes")
  ),
  metric(
    "loop-stop",
    "Reject an infinite loop",
    "ms",
    "Elapsed host time to reject the same while loop. ts0 rejects it during compilation. Run accepts it and reaches a configured 30 ms guest execution timeout.",
    loopSamples
  ),
]

const results = {
  slug: "vercel-run",
  measuredAt: new Date().toISOString().slice(0, 10),
  environment: {
    os:
      process.platform === "darwin"
        ? `macOS ${execFileSync("sw_vers", ["-productVersion"], { encoding: "utf8" }).trim()}`
        : version(),
    cpu: cpus()[0].model,
    node: process.versions.node,
  },
  versions,
  metrics,
  probes,
}
writeFileSync(
  new URL("results.json", import.meta.url),
  `${JSON.stringify(results, null, 2)}\n`
)
console.log(
  `Wrote ${metrics.length} metrics and ${probes.length} probes to results.json.`
)
