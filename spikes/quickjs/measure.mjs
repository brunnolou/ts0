import { execFile } from "node:child_process"
import { writeFile } from "node:fs/promises"
import { cpus, platform, release, totalmem } from "node:os"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"
import { browserRun, policy } from "./browser.mjs"
import { inputFingerprint, measuredVersions } from "./measurement-inputs.mjs"
import { browserAssets, bundleSizes, installedSizes } from "./sizes.mjs"
import { stripTypes } from "./strip.mjs"
import {
  corpusRepeats,
  deadlineMs,
  loopMaxFuel,
  loopRepeats,
  stopWarmups,
  warmups,
} from "./warm.mjs"
import { loopIterations, pricing } from "./workloads.mjs"

const execute = promisify(execFile)
const nodeCold = fileURLToPath(new URL("./node-cold.mjs", import.meta.url))
const coldWarmups = 5
const coldSamples = 35
const engineIds = ["ts0", "minimal", "default", "minimal-ts", "default-ts"]
const jsSource = stripTypes(pricing.source)
const labels = {
  ts0: "ts0",
  quickjs: "QuickJS",
  minimal: "QuickJS (minimal)",
  default: "QuickJS (default)",
  strip: "Sucrase",
  json: "QuickJS (JSON)",
  handles: "QuickJS (value handles)",
  "minimal-ts": "QuickJS (minimal + Sucrase)",
  "default-ts": "QuickJS (default + Sucrase)",
}

function metric(id, label, unit, method, values, better = "lower") {
  return {
    id,
    label,
    unit,
    better,
    method,
    values: Object.entries(values).map(([name, value]) => ({
      subject: name === "ts0" ? "ts0" : "alternative",
      label: labels[name],
      ...(Array.isArray(value) ? stats(value) : { value }),
    })),
  }
}

function stats(values) {
  const sorted = values.toSorted((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  const median =
    sorted.length % 2 === 0
      ? (sorted[middle - 1] + sorted[middle]) / 2
      : sorted[middle]
  return {
    value: Number(median.toFixed(3)),
    p95: Number(sorted[Math.ceil(sorted.length * 0.95) - 1].toFixed(3)),
    samples: sorted.length,
  }
}

function coldMeasurements(takeSample) {
  return (async () => {
    const values = Object.fromEntries(engineIds.map((id) => [id, []]))
    for (let trial = -coldWarmups; trial < coldSamples; trial++) {
      for (let column = 0; column < engineIds.length; column++) {
        const id = engineIds[(trial + coldWarmups + column) % engineIds.length]
        const elapsed = await takeSample(id)
        if (!Number.isFinite(elapsed) || elapsed < 0) {
          throw new Error(`Invalid cold-start sample for ${id}: ${elapsed}`)
        }
        if (trial >= 0) {
          values[id].push(elapsed)
        }
      }
    }
    return values
  })()
}

function coldMetrics(environment, method, values) {
  const {
    ts0,
    minimal,
    default: full,
    "minimal-ts": minimalTs,
    "default-ts": defaultTs,
  } = values
  const suffix = `${coldWarmups} warm-ups per setup. ${method}`
  const id = environment.toLowerCase()
  return [
    metric(
      `cold-${id}`,
      `First result in ${environment}, JavaScript input`,
      "ms",
      `QuickJS starts with JavaScript that already has its types removed. ts0 compiles the original pricing rule with its types. ${suffix}`,
      { ts0, minimal, default: full }
    ),
    metric(
      `cold-${id}-typescript`,
      `First result in ${environment}, TypeScript input`,
      "ms",
      `Same TypeScript pricing rule. QuickJS uses Sucrase and includes the WASM compile and context creation. ${suffix}`,
      { ts0, minimal: minimalTs, default: defaultTs }
    ),
  ]
}

async function browserMetrics(assets) {
  return browserRun(assets, jsSource, async (sample, version) => {
    const cold = await coldMeasurements(async (engine) => {
      const { elapsed, error } = await sample({ engine })
      if (error) {
        throw new Error(`Chromium cold start (${engine}): ${error}`)
      }
      return elapsed
    })

    console.log(
      "Measuring compilation, calls, loop speed and stop times in Chromium"
    )
    const { warm, error } = await sample({ warm: "" })
    if (error) {
      throw new Error(`Chromium warm measurements: ${error}`)
    }

    const ts0 = await sample({ engine: "ts0" }, "strict")
    if (ts0.error || !Number.isFinite(ts0.elapsed) || ts0.errors.length !== 0) {
      throw new Error(`ts0 failed CSP probe: ${JSON.stringify(ts0)}`)
    }
    const blocked = []
    for (const engine of ["minimal", "default"]) {
      const attempt = await sample({ engine }, "strict")
      const detail = [attempt.error, ...attempt.errors]
        .filter(Boolean)
        .join(" ")
      const message = attempt.errors.find((entry) =>
        /WebAssembly\.instantiate\(\).*Content Security Policy directive.*script-src 'self'/.test(
          entry
        )
      )
      if (!attempt.error || !message) {
        throw new Error(`Unexpected CSP result for ${engine}: ${detail}`)
      }
      blocked.push(message)
      // Check the fixed fixture with a legacy source query.
      const allowed = await sample(
        { engine, source: "export function price() { return 0 }" },
        "wasm"
      )
      if (
        allowed.error ||
        !Number.isFinite(allowed.elapsed) ||
        allowed.errors.length
      ) {
        throw new Error(
          `QuickJS failed with wasm-unsafe-eval: ${JSON.stringify(allowed)}`
        )
      }
    }
    const csp = {
      id: "csp",
      label: "Run under a strict browser content policy",
      ts0: `The pricing rule ran under ${policy} and returned ${pricing.expected} with no browser errors.`,
      alternative: `Both QuickJS setups ran after adding 'wasm-unsafe-eval'. The original policy blocked them. ${[...new Set(blocked)].join(" ")}`,
    }
    return { version, cold, warm, csp }
  })
}

async function main() {
  const assets = await browserAssets()
  const installed = await installedSizes()
  const browserSizes = Object.fromEntries(
    engineIds.map((id) => [
      id,
      bundleSizes(
        assets,
        id.endsWith("-ts") ? [id.replace(/-ts$/, ""), "strip"] : [id]
      ),
    ])
  )
  const stripper = bundleSizes(assets, ["strip"])
  const browserBytes = (field) =>
    Object.fromEntries(
      Object.entries(browserSizes).map(([id, sizes]) => [id, sizes[field]])
    )
  const sizeMethod =
    "esbuild minify, browser ESM, ES2022. QuickJS includes JS glue and the shared release-sync .wasm. TypeScript setups also include the Sucrase module."

  console.log("Measuring cold startup in Chromium")
  const browser = await browserMetrics(assets)

  console.log("Measuring cold startup in fresh Node processes")
  const node = await coldMeasurements(async (engine) => {
    const { stdout } = await execute(
      process.execPath,
      [nodeCold, engine, jsSource],
      {
        env: {
          ...process.env,
          NODE_COMPILE_CACHE: "",
          NODE_DISABLE_COMPILE_CACHE: "1",
        },
        timeout: 15_000,
      }
    )
    return Number(stdout.trim())
  })
  const { compileTimes, reportTimes, loopRates, runaway } = browser.warm
  const gzip = browserBytes("gzip")
  const compileMethod = `The programs calculate a price, summarize records, and update state. ${corpusRepeats} repeats per sample, ${warmups} warm-ups. The browser and engine are already running.`
  const metrics = [
    metric(
      "bundle-gzip",
      "Browser bundle size, gzip",
      "bytes",
      `${sizeMethod} gzip -9 per file.`,
      { ts0: gzip.ts0, minimal: gzip.minimal, "minimal-ts": gzip["minimal-ts"] }
    ),
    metric(
      "bundle-gzip-default",
      "Browser bundle size with default QuickJS, gzip",
      "bytes",
      `${sizeMethod} gzip -9 per file.`,
      { ts0: gzip.ts0, default: gzip.default, "default-ts": gzip["default-ts"] }
    ),
    metric(
      "bundle-raw",
      "Browser bundle size, uncompressed",
      "bytes",
      sizeMethod,
      browserBytes("raw")
    ),
    metric(
      "installed",
      "Installed package size",
      "bytes",
      "Logical file bytes, including transitive production dependencies once per setup. ts0 counts the workspace build's published files.",
      installed
    ),
    metric(
      "strip-gzip",
      "Extra bytes for TypeScript input, gzip",
      "bytes",
      "Additional Sucrase bundle, compressed with gzip -9. TypeScript input needs no separate bundle in ts0.",
      { ts0: 0, strip: stripper.gzip }
    ),
    metric(
      "strip-raw",
      "Extra bytes for TypeScript input, uncompressed",
      "bytes",
      "Additional uncompressed Sucrase bundle. TypeScript input needs no separate bundle in ts0.",
      { ts0: 0, strip: stripper.raw }
    ),
    ...coldMetrics(
      "Chromium",
      "Fresh page and browser context for each sample. The pricing fixture is loaded before timing. Measures from before engine imports through the first result. Assets are served locally with cache disabled.",
      browser.cold
    ),
    ...coldMetrics(
      "Node",
      "Fresh Node process for each sample. Time begins before dynamic import, after process launch. OS file caches may be warm.",
      node
    ),
    metric(
      "compile-corpus",
      "Compile three sample programs",
      "ms",
      `ts0 compiles TypeScript. QuickJS evaluates JavaScript with types already removed. ${compileMethod}`,
      { ts0: compileTimes.ts0, quickjs: compileTimes.minimal }
    ),
    metric(
      "compile-corpus-typescript",
      "Compile three sample programs from TypeScript",
      "ms",
      `ts0 compiles TypeScript. QuickJS uses Sucrase before evaluating the code. The Sucrase value shows just the time to remove types. ${compileMethod}`,
      {
        ts0: compileTimes.ts0,
        quickjs: compileTimes["minimal-ts"],
        strip: compileTimes.strip,
      }
    ),
    metric(
      "record-call",
      "Filter, sort and summarize 1,000 records",
      "ms",
      `One warm call per sample after ${warmups} warm-ups. Includes host-to-guest and guest-to-host conversion. QuickJS receives JSON over one string handle or makes per-record handles. Both paths use vm.dump() for the result.`,
      {
        ts0: reportTimes.ts0,
        json: reportTimes.minimal,
        handles: reportTimes.handles,
      }
    ),
    metric(
      "loop-throughput",
      "Arithmetic loop iterations per second",
      "per-second",
      `Same ${loopIterations} iterations per call. ${loopRepeats} warm calls per sample after ${warmups} warm-ups. The loop exhausts ts0's default fuel. The timed ts0 run raises fuel to the ${loopMaxFuel.toLocaleString("en-US")} hard ceiling.`,
      { ts0: loopRates.ts0, quickjs: loopRates.minimal },
      "higher"
    ),
    metric(
      "runaway-stop",
      "Time to stop a runaway program",
      "ms",
      `${stopWarmups} warm-ups. Timing starts at evalCode() or program.call() and includes the error back to the host. QuickJS uses a ${deadlineMs} ms deadline and ts0 uses a fuel limit.`,
      { ts0: runaway.timings.ts0, quickjs: runaway.timings.minimal }
    ),
  ]

  const os =
    platform() === "darwin"
      ? `macOS ${(await execute("sw_vers", ["-productVersion"])).stdout.trim()}`
      : `${platform()} ${release()}`
  const results = {
    slug: "quickjs",
    measuredAt: new Date().toISOString().slice(0, 10),
    environment: {
      os,
      cpu: cpus()[0].model,
      memory: `${Math.round(totalmem() / 1024 ** 3)} GiB`,
      node: process.version.slice(1),
      browser: `Chromium ${browser.version}`,
    },
    versions: measuredVersions(),
    inputsSha256: inputFingerprint(),
    metrics,
    probes: [browser.csp, runaway.probe],
  }
  await writeFile(
    new URL("./results.json", import.meta.url),
    JSON.stringify(results, null, 2) + "\n"
  )
  console.log("Wrote spikes/quickjs/results.json")
}

await main()
