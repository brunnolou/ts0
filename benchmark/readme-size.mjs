import { readFileSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { format, resolveConfig } from "prettier"
import { packageSizes } from "./package-sizes.mjs"

const root = new URL("../", import.meta.url)
const rows = packageSizes().map(
  ({ pkg, name, gzBytes, assembled }) =>
    `| [\`${name}\`](packages/${pkg}/README.md) | ${gzBytes.toLocaleString("en-US")} B | ${assembled.gzBytes.toLocaleString("en-US")} B |`
)
const begin = "<!-- size-table:start -->"
const end = "<!-- size-table:end -->"
const table = [
  begin,
  "",
  "| Package | Incremental gzip-9 | Assembled gzip-9 |",
  "| --- | ---: | ---: |",
  ...rows,
  "",
  "AI adapter measurements exclude the AI SDK and Zod peer dependencies. `@ts0/react` is an optional peer of `@ts0/ai` and is required for `@ts0/ai/react`.",
  "",
  end,
].join("\n")
const readme = new URL("README.md", root)
const current = readFileSync(readme, "utf8")
const sectionPattern =
  /<!-- size-table:start -->[\s\S]*?<!-- size-table:end -->/
if (!sectionPattern.test(current)) {
  throw new Error("Missing bundle size table markers in README.md.")
}
const filepath = fileURLToPath(readme)
const updated = await format(current.replace(sectionPattern, table), {
  ...(await resolveConfig(filepath)),
  filepath,
})
if (process.argv.includes("--check")) {
  if (current !== updated) {
    throw new Error(
      "Run pnpm size:docs to update the README bundle size table."
    )
  }
} else {
  writeFileSync(readme, updated)
}
