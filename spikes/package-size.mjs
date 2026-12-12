import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

function logicalBytes(path) {
  const stat = statSync(path)
  if (!stat.isDirectory()) {
    return stat.size
  }
  return readdirSync(path)
    .filter((name) => name !== "node_modules")
    .reduce((total, entry) => total + logicalBytes(join(path, entry)), 0)
}

function standalonePackageBytes(dir) {
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"))
  assert.deepEqual(
    pkg.dependencies ?? {},
    {},
    "Expected a package without runtime dependencies"
  )
  return logicalBytes(dir)
}

// pnpm rewrites the manifest and adds the workspace license when packing.
function packedCoreBytes() {
  const temporary = mkdtempSync(join(tmpdir(), "ts0-core-footprint-"))
  try {
    const { filename } = JSON.parse(
      execFileSync(
        "pnpm",
        [
          "--config.ignore-scripts=true",
          "--filter",
          "@ts0/core",
          "pack",
          "--json",
          "--pack-destination",
          temporary,
        ],
        { cwd: new URL("../", import.meta.url), encoding: "utf8" }
      )
    )
    execFileSync("tar", ["-xzf", filename, "-C", temporary])
    return standalonePackageBytes(join(temporary, "package"))
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
}

export { logicalBytes, packedCoreBytes, standalonePackageBytes }
