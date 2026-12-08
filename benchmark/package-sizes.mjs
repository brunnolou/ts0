import { execFileSync } from "node:child_process"
import { existsSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

function packageSizes() {
  const root = fileURLToPath(new URL("../packages/", import.meta.url))
  const reports = []
  for (const dir of readdirSync(root, { withFileTypes: true })) {
    const cwd = join(root, dir.name)
    if (!dir.isDirectory() || !existsSync(join(cwd, "benchmark/size.mjs"))) {
      continue
    }
    const json = execFileSync(
      process.execPath,
      ["benchmark/size.mjs", "--json"],
      {
        cwd,
        encoding: "utf8",
      }
    )
    reports.push({ pkg: dir.name, report: JSON.parse(json) })
  }
  return reports
    .sort(
      (a, b) =>
        b.report.gzBytes - a.report.gzBytes || a.pkg.localeCompare(b.pkg)
    )
    .flatMap(({ pkg, report }) =>
      [report, ...(report.entries ?? [])].map((entry) => ({ pkg, ...entry }))
    )
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  console.log(JSON.stringify(packageSizes()))
}

export { packageSizes }
