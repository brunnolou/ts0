import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

const root = new URL("../../", import.meta.url)
const host = "site/app/compare/pages/"
const spike = "spikes/json-render/"
const a2ui = "spikes/a2ui/"

const inputs = [
  "browser-measurements.mjs",
  "built-ts0.mjs",
  "fixtures.json",
  "incident-extensions.mjs",
  "incidents.json",
  "incidents.tsx.txt",
  "json-render-host.mjs",
  "measure.mjs",
  "measurement-inputs.mjs",
  "package.json",
  "threshold-extension.mjs",
  "threshold.json",
  "threshold.tsx.txt",
  "token-metrics.mjs",
  "ts0-host.ts",
]
  .map((file) => spike + file)
  .concat([
    host + "json-render-threshold.ts",
    "examples/story/server/guest-reference.ts",
    ...[
      "catalogs.mjs",
      "filtered-list-logic.mjs",
      "filtered-list.json",
      "host.mjs",
      "package.json",
      "prompts.mjs",
      "stateful-control-logic.mjs",
      "stateful-control.json",
    ].map((file) => a2ui + file),
  ])

function inputFingerprint() {
  const hash = createHash("sha256")
  for (const file of inputs) {
    hash.update(
      JSON.stringify([file, readFileSync(new URL(file, root), "utf8")])
    )
  }
  return hash.digest("hex")
}

function measuredVersions() {
  const packages = {
    "@ts0/core": "packages/core/",
    "@ts0/react": "packages/react/",
    "@json-render/core": spike + "node_modules/@json-render/core/",
    "@json-render/react": spike + "node_modules/@json-render/react/",
    "@a2ui/agent": a2ui + "node_modules/@a2ui/agent/",
    "@a2ui/react": a2ui + "node_modules/@a2ui/react/",
    "@a2ui/web_core": a2ui + "node_modules/@a2ui/web_core/",
    react: spike + "node_modules/react/",
    "react-dom": spike + "node_modules/react-dom/",
    "gpt-tokenizer": spike + "node_modules/gpt-tokenizer/",
    zod: spike + "node_modules/zod/",
    "zod (A2UI)": a2ui + "node_modules/zod/",
    esbuild: "node_modules/esbuild/",
  }
  return Object.fromEntries(
    Object.entries(packages).map(([name, directory]) => [
      name,
      JSON.parse(
        readFileSync(new URL(directory + "package.json", root), "utf8")
      ).version,
    ])
  )
}

export { inputFingerprint, measuredVersions }
