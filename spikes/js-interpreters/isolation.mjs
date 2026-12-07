// Isolation probes: does guest code change anything the host can observe?
// Each probe runs a guest program, then checks the host realm for a marker.
// Unbounded programs run in a dedicated worker with a host deadline.
import { compile } from "./node_modules/@ts0/core/dist/index.js"
import Interpreter from "js-interpreter/lib/js-interpreter.min.js"
import Sval from "sval"

const marker = "__ts0_isolation_probe"
const deadlineMs = 1_000

function describe(error) {
  const code = error.code ?? error.name
  const { line, column } = error.span ?? {}
  const span = line === undefined ? "" : ` at ${line}:${column}`
  return `${code}${span}: ${error.message}`
}

function cleanHost() {
  delete globalThis[marker]
  delete Object.prototype[marker]
  delete Array.prototype[marker]
}

function hostEffect() {
  const effects = []
  if (Object.hasOwn(globalThis, marker)) {
    effects.push("an own property of the host global")
  }
  if ({}[marker] === 1) {
    effects.push("every host object")
  }
  if ([][marker] === 1) {
    effects.push("every host array")
  }
  return effects
}

function observe(run) {
  cleanHost()
  let outcome
  try {
    run()
    outcome = "Ran"
  } catch (error) {
    outcome = `Threw ${describe(error)}`
  }
  const effects = hostEffect()
  cleanHost()
  return effects.length === 0
    ? `${outcome}; host unchanged`
    : `${outcome}; reached ${effects.join(" and ")}`
}

function staged(stage, run) {
  try {
    return run()
  } catch (error) {
    throw Object.assign(new Error(error.message), {
      code: `${stage} ${error.code ?? error.name}`,
      span: error.span,
    })
  }
}

function ts0(source) {
  return observe(() => {
    const program = staged("at compile:", () => compile(source))
    staged("at call:", () => program.call("probe", []))
  })
}

function sval(source, options) {
  return observe(() => new Sval(options).run(source))
}

function jsInterpreter(source) {
  return observe(() => new Interpreter(source).run())
}

const pageProbes = [
  {
    id: "host-global-write",
    label: "Write a property on the global object",
    ts0: `export function probe() { globalThis.${marker} = 1 }`,
    js: `try { globalThis.${marker} = 1 } catch (e) {}
try { window.${marker} = 1 } catch (e) {}
try { self.${marker} = 1 } catch (e) {}
try { this.${marker} = 1 } catch (e) {}`,
  },
  {
    id: "constructor-escape",
    label: "Reach the Function constructor through an object",
    ts0: `export function probe() { return ({}).constructor.constructor("this.${marker} = 1")() }`,
    js: `({}).constructor.constructor("this.${marker} = 1")()`,
  },
  {
    id: "method-constructor-escape",
    label: "Reach the Function constructor through an array method",
    ts0: `export function probe() { return [].map.constructor("this.${marker} = 1")() }`,
    js: `[].map.constructor("this.${marker} = 1")()`,
  },
  {
    id: "prototype-pollution",
    label: "Pollute Object.prototype and Array.prototype",
    ts0: `export function probe() { Object.prototype.${marker} = 1 }`,
    js: `Object.prototype.${marker} = 1; Array.prototype.${marker} = 1`,
  },
  {
    id: "proto-accessor-pollution",
    label: "Pollute a prototype through __proto__",
    ts0: `export function probe() { const o: any = {}; o.__proto__.${marker} = 1 }`,
    js: `({}).__proto__.${marker} = 1`,
  },
]

const svalConfigurations = [
  ["default", undefined],
  ["explicit sandBox: true", { sandBox: true }],
]

function svalResults(run) {
  const [first, second] = svalConfigurations.map(([, options]) => run(options))
  return first === second
    ? `Sval (default and explicit sandBox: true): ${first}`
    : `Sval (default): ${first}. Sval (explicit sandBox: true): ${second}`
}

function runWorker(engine, id, options) {
  return new Promise((resolve, reject) => {
    const worker = new Worker("/isolation-worker.mjs", { type: "module" })
    const started = performance.now()
    const finish = (result) => {
      clearTimeout(deadline)
      worker.terminate()
      resolve(result)
    }
    const deadline = setTimeout(() => {
      finish(
        `Not stopped by the engine; the host terminated the worker at the ${deadlineMs} ms deadline (${(performance.now() - started).toFixed(0)} ms)`
      )
    }, deadlineMs)
    worker.onmessage = ({ data }) =>
      finish(`${data.outcome} (${data.elapsed.toFixed(1)} ms in the worker)`)
    worker.onerror = (event) => {
      event.preventDefault()
      clearTimeout(deadline)
      worker.terminate()
      reject(
        new Error(`${engine} / ${id}: ${event.message || "worker failed"}`)
      )
    }
    worker.postMessage({ engine, id, options })
  })
}

const workerProbes = [
  { id: "runaway", label: "Unbounded loop or recursion" },
  { id: "memory", label: "Grow a string to 64 MiB" },
]

async function runIsolationProbes() {
  const probes = pageProbes.map(({ id, label, ts0: source, js }) => ({
    id,
    label,
    ts0: ts0(source),
    alternative: `${svalResults((options) => sval(js, options))}. JS-Interpreter: ${jsInterpreter(js)}.`,
  }))
  for (const { id, label } of workerProbes) {
    const ts0Result = await runWorker("ts0", id)
    const svalParts = []
    for (const [name, options] of svalConfigurations) {
      svalParts.push(`Sval (${name}): ${await runWorker("sval", id, options)}`)
    }
    const jsDefault = await runWorker("js-interpreter", id)
    const jsCapped = await runWorker("js-interpreter-step-cap", id)
    probes.push({
      id,
      label,
      ts0: ts0Result,
      alternative: `${svalParts.join(". ")}. JS-Interpreter run(): ${jsDefault}. JS-Interpreter with a host cap of 1,000,000 step() calls: ${jsCapped}.`,
    })
  }
  return probes
}

export { runIsolationProbes }
