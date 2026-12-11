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

function check(t, files) {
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
  for (const pkg of ["core", "dom", "react", "ai", "style", "ui-sdk"]) {
    mkdirSync(join(root, "packages", pkg, "src"), { recursive: true })
  }
  for (const [file, source] of Object.entries(files)) {
    writeFileSync(join(root, "packages", file), source)
  }
  const result = spawnSync(process.execPath, [checker], { encoding: "utf8" })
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
