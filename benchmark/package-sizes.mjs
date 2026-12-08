import { execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"

function packageSizes() {
  return ["core", "react", "dom", "style", "ai"].flatMap((pkg) => {
    const report = JSON.parse(
      execFileSync(process.execPath, ["benchmark/size.mjs", "--json"], {
        cwd: fileURLToPath(new URL(`../packages/${pkg}/`, import.meta.url)),
        encoding: "utf8",
      })
    )
    return [report, ...(report.entries ?? [])].map((entry) => ({
      pkg,
      ...entry,
    }))
  })
}

export { packageSizes }
