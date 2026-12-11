import { appendFileSync, readFileSync, writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { packageSizes } from "../benchmark/package-sizes.mjs"

const budgetFile = new URL("../benchmark/size-budget.json", import.meta.url)
const metrics = ["incremental", "assembled"]

function measurements(reports) {
  const entries = Object.create(null)
  for (const { name, gzBytes, assembled } of reports) {
    if (
      Object.hasOwn(entries, name) ||
      ![gzBytes, assembled.gzBytes].every(
        (n) => Number.isSafeInteger(n) && n > 0
      )
    ) {
      throw new Error(`Invalid or duplicate bundle measurement for ${name}`)
    }
    entries[name] = { incremental: gzBytes, assembled: assembled.gzBytes }
  }
  return entries
}

// Each measurement may grow by at most maxGrowthPercent per change, and an
// entry's assembled size never passes its absolute ceiling.
function compareSizes(current, { maxGrowthPercent, ceilings = {}, entries }) {
  if (!Number.isFinite(maxGrowthPercent) || maxGrowthPercent < 0) {
    throw new Error("Invalid maxGrowthPercent in size budget")
  }
  for (const [name, ceiling] of Object.entries(ceilings)) {
    if (!Object.hasOwn(entries, name) || !Number.isSafeInteger(ceiling)) {
      throw new Error(`Invalid size ceiling for ${name}`)
    }
  }
  const lines = [
    "### Bundle sizes (gzip-9 bytes; AI SDK and Zod peers excluded)",
    "",
    "| Entry | Measurement | Baseline | Current | Budget | Ceiling | Result |",
    "| --- | --- | ---: | ---: | ---: | ---: | --- |",
  ]
  let passed = true
  const names = new Set([...Object.keys(current), ...Object.keys(entries)])
  for (const name of [...names].sort()) {
    for (const metric of metrics) {
      const before = entries[name]?.[metric]
      const now = current[name]?.[metric]
      if (
        Object.hasOwn(entries, name) &&
        !(Number.isSafeInteger(before) && before > 0)
      ) {
        throw new Error(`Invalid ${metric} baseline for ${name}`)
      }
      const budget =
        before && Math.floor((before * (100 + maxGrowthPercent)) / 100)
      const ceiling = metric === "assembled" ? ceilings[name] : undefined
      const result =
        before === undefined
          ? "New entry"
          : now === undefined
            ? "Missing entry"
            : now > ceiling
              ? "Over ceiling"
              : now > budget
                ? "Over budget"
                : "OK"
      if (result !== "OK") {
        passed = false
      }
      lines.push(
        `| \`${name}\` | ${metric} | ${before ?? "—"} | ${now ?? "—"} | ${budget ?? "—"} | ${ceiling ?? "—"} | ${result} |`
      )
    }
  }
  return { passed, table: lines.join("\n") + "\n" }
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const current = measurements(packageSizes())
  const baseline = JSON.parse(readFileSync(budgetFile, "utf8"))
  if (process.argv.includes("--update")) {
    baseline.entries = current
    writeFileSync(budgetFile, JSON.stringify(baseline, null, 2) + "\n")
  }
  const { passed, table } = compareSizes(current, baseline)
  console.log(table)
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, table)
  }
  if (!passed) {
    console.error(
      "Review the change. To accept new baselines, run pnpm check:size --update."
    )
    process.exitCode = 1
  }
}

export { compareSizes, measurements }
