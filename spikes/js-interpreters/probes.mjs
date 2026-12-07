import { compile } from "./node_modules/@ts0/core/dist/index.js"
import Interpreter from "js-interpreter/lib/js-interpreter.min.js"
import Sval from "sval"
import { workloads } from "./workloads.mjs"

function observe(stage, fn) {
  try {
    return String(fn())
  } catch (error) {
    const diagnostic = error.code ?? error.name
    const { line, column } = error.span ?? {}
    const span = line === undefined ? "" : ` at ${line}:${column}`
    return `${stage}: ${diagnostic}${span}: ${error.message}`
  }
}

function ts0(source, args, options) {
  let program
  const compilation = observe("Compile", () => {
    program = compile(`export function probe(input) { ${source} }`, options)
    return "Accepted"
  })
  return program
    ? observe("Call", () => program.call("probe", args))
    : compilation
}

const svalConfigurations = [
  ["default", undefined],
  ["explicit sandBox: true", { sandBox: true }],
]

function describeSval([defaultResult, explicitResult]) {
  return defaultResult === explicitResult
    ? `Sval (default and explicit sandBox: true): ${defaultResult}`
    : `Sval (default): ${defaultResult}. Sval (explicit sandBox: true): ${explicitResult}`
}

function sval(expression, options) {
  return observe("Run", () => {
    const interpreter = new Sval(options)
    interpreter.run(`exports.result = ${expression};`)
    return interpreter.exports.result
  })
}

function jsInterpreter(expression) {
  return observe("Run", () => {
    const interpreter = new Interpreter(expression)
    interpreter.run()
    return interpreter.value
  })
}

function importedMutation(options) {
  const raw = { count: 1 }
  const protectedInput = { count: 1 }
  const copy = structuredClone(protectedInput)
  const interpreter = new Sval(options)
  interpreter.import({ raw, copy })
  interpreter.run("raw.count = 2; copy.count = 2;")
  return `raw import → host count ${raw.count}; cloned import → host count ${protectedInput.count}, guest copy count ${copy.count}`
}

function convertedMutation() {
  const input = { count: 1 }
  const interpreter = new Interpreter(
    "input.count = 2; input.count;",
    (vm, global) => {
      vm.setProperty(global, "input", vm.nativeToPseudo(input))
    }
  )
  interpreter.run()
  return `nativeToPseudo input → host count ${input.count}, guest count ${interpreter.value}`
}

async function runProbes() {
  const probe = (id, label, ts0Result, measureSval, jsInterpreterResult) => ({
    id,
    label,
    ts0: ts0Result,
    alternative: `${describeSval(svalConfigurations.map(([, options]) => measureSval(options)))}. JS-Interpreter: ${jsInterpreterResult}.`,
  })

  const types = ["globalThis", "window", "process"].map((name) =>
    probe(
      name === "globalThis" ? "global-this" : name,
      `Guest-visible type of ${name} (Chromium)`,
      ts0(`return typeof ${name};`),
      (options) => sval(`typeof ${name}`, options),
      jsInterpreter(`typeof ${name}`)
    )
  )

  const jsxSource = "function view() { return <output>7</output>; }"
  const nativeInputs = [
    { id: "ts", label: "TypeScript", source: workloads[0].source },
    { id: "tsx", label: "TSX", source: workloads.at(-1).source },
    { id: "jsx", label: "JSX", source: jsxSource },
  ].map(({ id, label, source }) => {
    return probe(
      `raw-${id}`,
      `Direct ${label} input`,
      id === "jsx"
        ? observe("Compile", () => {
            compile(`${source}\nexport { view };`, { jsx: true })
            return "Accepted"
          })
        : "Accepted and returned the expected output",
      (options) => observe("Parse", () => new Sval(options).parse(source)),
      observe("Parse", () => new Interpreter(source))
    )
  })

  return [
    ...nativeInputs,
    ...types,
    probe(
      "while-syntax",
      "Finite while loop syntax",
      ts0("let n = 0; while (n < 10) { n = n + 1; } return n;"),
      (options) =>
        sval(
          "(function () { var n = 0; while (n < 10) { n = n + 1; } return n; })()",
          options
        ),
      jsInterpreter("var n = 0; while (n < 10) { n = n + 1; } n;")
    ),
    probe(
      "mutation",
      "Mutate a host-provided record",
      ts0("input.count = 2; return input.count;", [{ count: 1 }]),
      importedMutation,
      convertedMutation()
    ),
    await measureResource("execution-limit", "Run a finite 100-iteration loop"),
    await measureResource("memory-limit", "Allocate a 64-character string"),
    await measureResource(
      "deadline-control",
      "Terminate an idle control worker"
    ),
    probe(
      "random",
      "Random number availability",
      ts0("return typeof Math.random();"),
      (options) => sval("typeof Math.random()", options),
      jsInterpreter("typeof Math.random()")
    ),
    probe(
      "clock",
      "Clock availability",
      ts0("return typeof Date.now();"),
      (options) => sval("typeof Date.now()", options),
      jsInterpreter("typeof Date.now()")
    ),
  ]
}

const deadlineMs = 1_000
const warmupSamples = 10
const retainedSamples = 50

function runWorker(engine, id, options) {
  return new Promise((resolve, reject) => {
    const worker = new Worker("/probe-worker.mjs", { type: "module" })
    const started = performance.now()
    const finish = (settle, result) => {
      clearTimeout(deadline)
      worker.terminate()
      settle(result)
    }
    const deadline = setTimeout(() => {
      finish(resolve, {
        outcome: `Host requested worker termination at the ${deadlineMs} ms deadline`,
        deadlineElapsed: performance.now() - started,
      })
    }, deadlineMs)
    worker.onmessage = (event) => finish(resolve, event.data)
    worker.onerror = ({ message }) =>
      finish(
        reject,
        new Error(
          `${engine ?? "Idle worker"} / ${id}: ${message || "Worker failed to load"}.`
        )
      )
    worker.postMessage({ engine, id, options, warmupSamples, retainedSamples })
  })
}

function formatWorkerResult(result) {
  const { outcome, median, p95, deadlineElapsed } = result
  if (deadlineElapsed !== undefined) {
    return `${outcome} (${deadlineElapsed.toFixed(2)} ms observed)`
  }
  return `${outcome} (${median.toFixed(3)} ms median, ${p95.toFixed(3)} ms p95, n=${retainedSamples})`
}

async function measureResource(id, label) {
  if (id === "deadline-control") {
    const result = await runWorker(undefined, id)
    const outcome = formatWorkerResult(result)
    return {
      id,
      label,
      ts0: outcome,
      alternative: "Host-only control, shared across engines.",
    }
  }
  const ts0Result = await runWorker("ts0", id)
  const svalResults = []
  for (const [label, options] of svalConfigurations) {
    const result = await runWorker("sval", id, options)
    svalResults.push(`Sval (${label}): ${formatWorkerResult(result)}`)
  }
  const jsResult = await runWorker("js-interpreter", id)
  return {
    id,
    label,
    ts0: formatWorkerResult(ts0Result),
    alternative: `${svalResults.join(". ")}. JS-Interpreter: ${formatWorkerResult(jsResult)}.`,
  }
}

function runResourceProbe(engine, id, options) {
  const smallString = "a".repeat(32)
  const smallAllocation = `("${smallString}" + "${smallString}").length`
  const finiteLoop = "var sum = 0; for (var i = 0; i < 100; i++) { sum += 1; }"

  if (engine === "ts0") {
    return id === "execution-limit"
      ? ts0(
          "let sum = 0; for (const n of input) { sum = sum + n; } return sum;",
          [Array.from({ length: 100 }, () => 1)],
          { limits: { maxFuel: 30 } }
        )
      : ts0("return input + input;", [smallString], {
          limits: { maxMemory: 40 },
        })
  }
  if (engine === "sval") {
    return id === "execution-limit"
      ? `Completed in-thread with result ${sval(`(function () { ${finiteLoop} return sum; })()`, options)}; public API has no step or fuel option`
      : `Completed in-thread with string length ${sval(smallAllocation, options)}; no documented memory meter`
  }
  if (id === "memory-limit") {
    return `Completed in-thread with string length ${jsInterpreter(smallAllocation)}; no documented memory meter`
  }

  const stepping = new Interpreter(finiteLoop)
  const stepCount = 10
  let hasWork = true
  for (let i = 0; i < stepCount && hasWork; i += 1) {
    hasWork = stepping.step()
  }
  return `Host stopped stepping in-thread at a cap of ${stepCount} step() calls (work remaining: ${hasWork})`
}

export { runProbes, runResourceProbe }
