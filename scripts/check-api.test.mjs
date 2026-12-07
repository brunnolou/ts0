import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { diffApi, extractApi } from "./check-api.mjs"

test("compares public re-exports, overloads and reachable helper types", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ts0-api-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const entry = join(dir, "index.d.ts")
  const internal = join(dir, "internal.d.ts")
  const entries = { pkg: entry }
  writeFileSync(
    entry,
    'export { run as call, Model, Old } from "./internal.js"'
  )
  const declarations = `
    type Options = { readonly limit?: number }
    export declare function run(x: Options): string
    export declare function run(x: number): number
    export declare class Model {}
    export type Old = string
    export type Unused = boolean
  `
  writeFileSync(internal, declarations)
  const before = extractApi(entries)
  assert.deepEqual(Object.keys(before.pkg), ["Model", "Old", "call"])
  assert.match(before.pkg.call.join("\n"), /run\(x: number\): number/)
  writeFileSync(
    internal,
    declarations.replace("Unused = boolean", "Unused = string")
  )
  assert.deepEqual(extractApi(entries), before)

  writeFileSync(
    internal,
    declarations.replace("limit?: number", "limit: number")
  )
  writeFileSync(
    entry,
    'export { type Model, run as call, Old as New } from "./internal.js"'
  )
  const changes = diffApi(before, extractApi(entries))
  assert.deepEqual(
    changes.filter((line) => /^[A-Z]/.test(line)),
    [
      "Changed pkg / Model",
      "Added pkg / New",
      "Removed pkg / Old",
      "Changed pkg / call",
    ]
  )
  assert.match(changes.join("\n"), /\+ .*readonly limit: number/)
})
