import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

function run(t, files) {
  const root = mkdtempSync(join(tmpdir(), "ts0-import-check-"))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  mkdirSync(join(root, "scripts"))
  const checker = join(root, "scripts/check-imports.mjs")
  copyFileSync(new URL("./check-imports.mjs", import.meta.url), checker)
  symlinkSync(
    fileURLToPath(new URL("../node_modules", import.meta.url)),
    join(root, "node_modules"),
    "junction"
  )
  for (const pkg of ["core", "dom", "react", "ai", "style", "ui-sdk", "ts0"]) {
    mkdirSync(join(root, "packages", pkg, "src"), { recursive: true })
  }
  for (const [file, source] of Object.entries(files)) {
    writeFileSync(join(root, "packages", file), source)
  }
  return spawnSync(process.execPath, [checker], { encoding: "utf8" })
}

function check(t, files) {
  const result = run(t, files)
  assert.equal(result.status, 1, result.stdout || result.stderr)
  return result.stderr
}

test("refuses ambient references and indirect dynamic evaluation in allowed files", (t) => {
  const errors = check(t, {
    "core/src/index.ts": `
      const evaluate = (0, eval)
      const ctor = globalThis["Function"]
      const mode = process.env.MODE
      const loader = require
    `,
    "core/src/boundary.ts": "const indirect = globalThis.eval",
    "dom/src/policy.ts": "const request = fetch",
    "ai/src/run-tool.ts": "const host = globalThis",
  })
  for (const expected of [
    '@ts0/core/index.ts: forbidden runtime reference "eval"',
    '@ts0/core/index.ts: forbidden runtime reference "Function"',
    '@ts0/core/index.ts: ambient global "process"',
    '@ts0/core/index.ts: ambient global "require"',
    '@ts0/core/boundary.ts: forbidden runtime reference "eval"',
    '@ts0/core/boundary.ts: ambient global "globalThis"',
    '@ts0/dom/policy.ts: ambient global "fetch"',
    '@ts0/ai/run-tool.ts: ambient global "globalThis"',
  ]) {
    assert.ok(errors.includes(expected), errors)
  }
})

test("checks type import expressions against the async layer allowlist", (t) => {
  const errors = check(t, {
    "core/src/async.ts": 'export type Entry = typeof import("./durable.js")',
    "core/src/async-program.ts":
      'type Journal = import("./task-journal.js").Manifest',
  })
  assert.match(errors, /async\.ts: disallowed layer import .*durable\.js/)
  assert.match(
    errors,
    /async-program\.ts: disallowed layer import .*task-journal\.js/
  )
})

test("accepts declarations and the facade's core re-export", (t) => {
  const result = run(t, {
    "ts0/src/index.ts": `import { compile } from "@ts0/core"
export type { Program } from "@ts0/core"
interface Shape {
  fetch: string
  eval: string
}
function read(input: Shape) {
  return input.fetch
}
export function use(input: Shape) {
  return [compile, read(input)] as const
}`,
  })
  assert.equal(result.status, 0, result.stderr)
})

test("reports an inline import type in the ts0 facade", (t) => {
  const errors = check(t, {
    "ts0/src/index.ts":
      'export type Facade = typeof import("@ts0/core/durable")',
  })
  assert.match(
    errors,
    /ts0\/index\.ts: disallowed external import or re-export "@ts0\/core\/durable"/
  )
})
