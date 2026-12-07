import { createHash } from "node:crypto"
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const exported = join(root, "site", "out")
const out = join(root, "site", "dist")
const examples = ["workbench", "story"]

if (!existsSync(join(exported, "index.html"))) {
  throw new Error("site has no static export. Run pnpm build first.")
}

rmSync(out, { recursive: true, force: true })
cpSync(exported, out, { recursive: true })

// Next emits classic inline bootstrap scripts. Same-origin files let them run
// at the same parsing positions under the deployment's strict script-src policy.
const scripts = "/_next/static/bootstrap"
mkdirSync(join(out, scripts), { recursive: true })
for (const entry of readdirSync(out, {
  recursive: true,
  withFileTypes: true,
})) {
  if (!entry.isFile() || !entry.name.endsWith(".html")) {
    continue
  }
  const page = join(entry.parentPath, entry.name)
  const html = readFileSync(page, "utf8").replace(
    /<script( id="_R_")?>([^]*?)<\/script>/g,
    (_, attributes = "", source) => {
      const hash = createHash("sha256").update(source).digest("hex")
      const asset = `${scripts}/${hash}.js`
      writeFileSync(join(out, asset), source)
      return `<script${attributes} src="${asset}"></script>`
    }
  )
  writeFileSync(page, html)
}

for (const example of examples) {
  const build = join(root, "examples", example, "dist")
  if (!existsSync(join(build, "index.html"))) {
    throw new Error(
      `examples/${example} has no build output. Run pnpm build before building the site.`
    )
  }
  cpSync(build, join(out, example), { recursive: true })
}

console.log(`Built site/dist with the ${examples.join(" and ")} examples.`)
