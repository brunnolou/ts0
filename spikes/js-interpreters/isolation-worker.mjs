import { compile } from "./node_modules/@ts0/core/dist/index.js"
import Interpreter from "js-interpreter/lib/js-interpreter.min.js"
import Sval from "sval"

const javascript = {
  runaway: "(function () { while (true) {} })()",
  memory:
    '(function () { var s = "x"; for (var i = 0; i < 26; i++) { s = s + s; } return s.length; })()',
}

// ts0 has no while loop. Unbounded recursion is the nearest unbounded program.
const typescript = {
  runaway: "export function probe(n: number): number { return probe(n + 1) }",
  memory:
    'export function probe(steps: number[]) { let s = "x"\n for (const step of steps) { s = s + s }\n return s.length }',
}
const ts0Args = {
  runaway: [0],
  memory: [Array.from({ length: 26 }, (_, i) => i)],
}
const stepCap = 1_000_000

function run(engine, id, options) {
  if (engine === "ts0") {
    const program = compile(typescript[id])
    return `Returned ${program.call("probe", ts0Args[id])}`
  }
  if (engine === "sval") {
    const interpreter = new Sval(options)
    interpreter.run(`exports.result = ${javascript[id]}`)
    return `Returned ${interpreter.exports.result}`
  }
  const interpreter = new Interpreter(javascript[id])
  if (engine === "js-interpreter") {
    interpreter.run()
    return `Returned ${interpreter.pseudoToNative(interpreter.value)}`
  }
  let steps = 0
  while (steps < stepCap && interpreter.step()) {
    steps += 1
  }
  return steps === stepCap
    ? `Stopped in-thread by the host step cap`
    : `Returned ${interpreter.pseudoToNative(interpreter.value)}`
}

self.onmessage = ({ data: { engine, id, options } }) => {
  const start = performance.now()
  let outcome
  try {
    outcome = run(engine, id, options)
  } catch (error) {
    const code = error.code ?? error.name
    const { line, column } = error.span ?? {}
    const span = line === undefined ? "" : ` at ${line}:${column}`
    outcome = `Stopped: ${code}${span}: ${error.message}`
  }
  self.postMessage({ outcome, elapsed: performance.now() - start })
}
