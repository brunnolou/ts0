import { mkdir, writeFile } from "node:fs/promises"
import { arch, cpus, platform, release, totalmem } from "node:os"
import { fileURLToPath } from "node:url"
import { runInBrowsers } from "./serve-page.mjs"

const browsers = await runInBrowsers(
  "browser/benchmark-page.mjs",
  async (page, url, name, version) => {
    console.log(`Measuring ${name} ${version}`)
    await page.goto(url)
    return page.evaluate(() => window.runBenchmark())
  }
)

const output = new URL("./dist/benchmark.json", import.meta.url)
await mkdir(new URL("./dist/", import.meta.url), { recursive: true })
await writeFile(
  output,
  JSON.stringify(
    {
      date: new Date().toISOString(),
      machine: {
        cpu: cpus()[0].model,
        memoryBytes: totalmem(),
        os: platform(),
        release: release(),
        arch: arch(),
      },
      nodeVersion: process.version,
      browsers,
    },
    null,
    2
  ) + "\n"
)
console.log(fileURLToPath(output))
