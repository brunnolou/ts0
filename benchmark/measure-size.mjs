import { fileURLToPath } from "node:url"
import { gzipSync } from "node:zlib"

const forbiddenCode = /\b(?:eval|Function)\s*\(|\bnew\s+Function\b|["'`]node:/

function bytes(output) {
  return {
    rawBytes: output.contents.byteLength,
    gzBytes: gzipSync(output.contents, { level: 9 }).byteLength,
  }
}

function formatSize(bytes) {
  return `${(bytes / 1024).toFixed(2)} KiB (${bytes} B)`
}

async function measureSize(build, script, options) {
  const {
    name,
    entry = "src/index.ts",
    external = [],
    assembledExternal = [],
    forbidden = forbiddenCode,
    fixture,
  } = options
  const root = fileURLToPath(new URL("../", script))
  const settings = {
    absWorkingDir: root,
    bundle: true,
    minify: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    write: false,
  }
  const incremental = await build({
    ...settings,
    entryPoints: [entry],
    external,
    metafile: true,
  })
  const [output] = incremental.outputFiles
  const inputs = Object.keys(incremental.metafile.inputs)
  const [meta] = Object.values(incremental.metafile.outputs)
  if (
    inputs.some((input) => !input.startsWith("src/")) ||
    meta.imports.some(
      (entry) => !entry.external || !external.includes(entry.path)
    ) ||
    forbidden.test(output.text)
  ) {
    throw new Error(`${name} bundle contains forbidden imports or code.`)
  }
  const local = bytes(output)
  let assembled = local
  if (fixture || external.length > 0) {
    const { outputFiles } = await build({
      ...settings,
      external: assembledExternal,
      ...(fixture
        ? { stdin: { resolveDir: root, contents: fixture(name) } }
        : { entryPoints: [entry] }),
    })
    if (forbidden.test(outputFiles[0].text)) {
      throw new Error(`${name} assembled bundle contains forbidden code.`)
    }
    assembled = bytes(outputFiles[0])
  }
  return { name, entry, ...local, assembled, inputs }
}

function printSizes(primary, ...entries) {
  const reports = [primary, ...entries]
  if (process.argv.includes("--json")) {
    const report = {
      ...primary,
      rawKiB: Number((primary.rawBytes / 1024).toFixed(2)),
      gzKiB: Number((primary.gzBytes / 1024).toFixed(2)),
    }
    if (entries.length > 0) {
      report.entries = entries
      report.buttonOnly = Object.fromEntries(
        reports.map(({ name, assembled }) => [name, assembled])
      )
    }
    console.log(JSON.stringify(report, null, 2))
    return
  }
  for (const { name, rawBytes, gzBytes, assembled } of reports) {
    console.log(
      `${name} min: ${formatSize(rawBytes)}    gzip-9: ${formatSize(gzBytes)}    assembled gzip-9: ${formatSize(assembled.gzBytes)}`
    )
  }
}

export { forbiddenCode, measureSize, printSizes }
