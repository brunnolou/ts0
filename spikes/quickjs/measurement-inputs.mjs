import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { findPackageJSON } from "node:module"

const inputs = [
  "../package-size.mjs",
  "browser-runner.mjs",
  "browser.mjs",
  "cold.mjs",
  "measure.mjs",
  "measurement-inputs.mjs",
  "node-cold.mjs",
  "package.json",
  "quickjs-api.mjs",
  "quickjs-default.mjs",
  "quickjs-minimal.mjs",
  "sizes.mjs",
  "strip.mjs",
  "warm.mjs",
  "workloads.mjs",
]

function inputFingerprint() {
  const hash = createHash("sha256")
  for (const file of inputs) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8")
    hash.update(JSON.stringify([file, source]))
  }
  return hash.digest("hex")
}

function measuredVersions() {
  const { dependencies } = JSON.parse(
    readFileSync(new URL("./package.json", import.meta.url), "utf8")
  )
  const packages = [...Object.keys(dependencies), "esbuild", "playwright"]
  return Object.fromEntries(
    packages.map((name) => {
      const path = findPackageJSON(name, import.meta.url)
      const { version } = JSON.parse(readFileSync(path, "utf8"))
      return [name, version]
    })
  )
}

export { inputFingerprint, measuredVersions }
