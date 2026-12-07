import { build } from "esbuild"
import { measureSize, printSizes } from "../../../benchmark/measure-size.mjs"

function asyncConsumer(durable) {
  return () => `
    import { compileAsync } from "./src/async.ts"
    ${durable ? 'import { runDurable } from "./src/durable.ts"' : ""}
    const program = compileAsync(
      'import { read } from "host"; export async function run(x) { return await read(x) }',
      { effects: { host: { read: (_context, value) => value } } }
    )
    export const call = (value) => program.call("run", [value])
    ${durable ? "export const resume = (options) => runDurable(program, options)" : ""}
  `
}

printSizes(
  await measureSize(build, import.meta.url, {
    name: "@ts0/core",
    forbidden:
      /\beval\s*\(|\bnew\s+Function\b|\bFunction\s*\(|\bmeriyah\b|\bnode:/,
  }),
  await measureSize(build, import.meta.url, {
    name: "@ts0/core/async (call)",
    entry: "src/async.ts",
    fixture: asyncConsumer(false),
    forbidden:
      /\beval\s*\(|\bnew\s+Function\b|\bFunction\s*\(|["'`]node:|JOURNAL_/,
  }),
  await measureSize(build, import.meta.url, {
    name: "@ts0/core/async (call + durable)",
    entry: "src/durable.ts",
    fixture: asyncConsumer(true),
  })
)
