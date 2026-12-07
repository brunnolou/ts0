import assert from "node:assert/strict"
import {
  checkSummary,
  completed,
  customerId,
  effects,
  runSource,
  tools,
  ts0Source,
} from "./workload.mjs"

const subject = process.argv[2]
let value
if (subject === "ts0") {
  const { compileAsync } = await import("../../packages/core/dist/async.js")
  const program = compileAsync(ts0Source(), { effects })
  value = await program.call("summarize", [customerId])
} else {
  assert.equal(subject, "alternative")
  const { run } = await import("run")
  value = completed(
    await run({ source: runSource(), hostFunctions: { tools } })
  )
}
checkSummary(value)
process.stdout.write("ok\n")
