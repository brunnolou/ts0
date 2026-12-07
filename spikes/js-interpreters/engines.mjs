import { compile } from "./node_modules/@ts0/core/dist/index.js"
import Interpreter from "js-interpreter/lib/js-interpreter.min.js"
import { transform } from "sucrase"
import Sval from "sval"
import { ts0Source } from "./workloads.mjs"

const jsxFactory = `function h(type, props, child) {
  return { type: type, props: props, children: [child] };
}`

function transpile({ source, jsx }) {
  return transform(
    source,
    jsx
      ? {
          transforms: ["typescript", "jsx"],
          disableESTransforms: true,
          jsxRuntime: "classic",
          jsxPragma: "h",
          production: true,
        }
      : { transforms: ["typescript"], disableESTransforms: true }
  ).code
}

function javascript(workload) {
  const source = transpile(workload)
  return workload.jsx ? `${jsxFactory}\n${source}` : source
}

const engines = [
  {
    subject: "ts0",
    label: "ts0",
    prepare(workload) {
      const source = ts0Source(workload)
      return () => compile(source, { jsx: workload.jsx })
    },
    callable(workload) {
      const program = this.prepare(workload)()
      return (input) => program.call(workload.name, [input])
    },
  },
  {
    subject: "alternative",
    label: "Sval",
    prepare(workload) {
      const interpreter = new Sval()
      return () => interpreter.parse(javascript(workload))
    },
    callable(workload) {
      const interpreter = new Sval()
      interpreter.run(
        `${javascript(workload)}\nexports.entry = ${workload.name};`
      )
      return interpreter.exports.entry
    },
  },
  {
    subject: "alternative",
    label: "JS-Interpreter",
    prepare(workload, iterations) {
      const contexts = Array.from(
        { length: iterations },
        () => new Interpreter("")
      )
      return (i) => contexts[i].appendCode(javascript(workload))
    },
    callable(workload) {
      const interpreter = new Interpreter(javascript(workload))
      interpreter.run()
      return (input) => {
        interpreter.setProperty(
          interpreter.globalObject,
          "input",
          interpreter.nativeToPseudo(input)
        )
        interpreter.appendCode(`${workload.name}(input);`)
        interpreter.run()
        return interpreter.pseudoToNative(interpreter.value)
      }
    },
  },
]

export { engines, transpile }
