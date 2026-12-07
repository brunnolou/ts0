import { readdir, readFile, realpath, stat } from "node:fs/promises"
import { findPackageJSON } from "node:module"
import { dirname, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { gzipSync } from "node:zlib"
import { build } from "esbuild"

const root = fileURLToPath(new URL(".", import.meta.url))
const core = await realpath(join(root, "node_modules/@ts0/core"))
const wasm = await readFile(
  new URL(import.meta.resolve("@jitl/quickjs-wasmfile-release-sync/wasm"))
)
const wasmFile = "emscripten-module.wasm"
const sizeEntries = {
  ts0: join(core, "dist/index.js"),
  minimal: "quickjs-minimal.mjs",
  default: "quickjs-default.mjs",
  strip: "strip.mjs",
}

async function browserAssets() {
  const bundles = await Promise.all(
    Object.entries(sizeEntries).map(async ([name, entry]) => {
      const { outputFiles } = await build({
        absWorkingDir: root,
        entryPoints: [entry],
        outfile: `${name}.mjs`,
        bundle: true,
        minify: true,
        format: "esm",
        platform: "browser",
        target: "es2022",
        write: false,
      })
      return [`${name}.mjs`, outputFiles[0].contents]
    })
  )
  return new Map([...bundles, [wasmFile, wasm]])
}

function bundleSizes(assets, ids) {
  const files = ids.map((id) => assets.get(`${id}.mjs`))
  if (ids.includes("minimal") || ids.includes("default")) {
    files.push(assets.get(wasmFile))
  }
  return {
    raw: files.reduce((total, file) => total + file.byteLength, 0),
    gzip: files.reduce(
      (total, file) => total + gzipSync(file, { level: 9 }).byteLength,
      0
    ),
  }
}

async function pathBytes(path) {
  const info = await stat(path)
  if (!info.isDirectory()) {
    return info.size
  }
  const names = await readdir(path)
  const sizes = await Promise.all(
    names
      .filter((name) => name !== "node_modules")
      .map((name) => pathBytes(join(path, name)))
  )
  return sizes.reduce((total, bytes) => total + bytes, 0)
}

async function packageBytes(names) {
  const seen = new Set()
  async function visit(name, parent) {
    const manifest = await realpath(findPackageJSON(name, parent))
    if (seen.has(manifest)) {
      return 0
    }
    seen.add(manifest)
    const pkg = JSON.parse(await readFile(manifest, "utf8"))
    const bytes = await pathBytes(dirname(manifest))
    const deps = Object.keys(pkg.dependencies ?? {})
    const nestedRequire = pathToFileURL(manifest)
    const sizes = await Promise.all(
      deps.map((dep) => visit(dep, nestedRequire))
    )
    return bytes + sizes.reduce((total, size) => total + size, 0)
  }
  const sizes = await Promise.all(
    names.map((name) => visit(name, import.meta.url))
  )
  return sizes.reduce((total, size) => total + size, 0)
}

async function installedSizes() {
  const entries = await readdir(core)
  const manifest = JSON.parse(
    await readFile(join(core, "package.json"), "utf8")
  )
  const published = entries.filter(
    (name) =>
      manifest.files.includes(name) || /^(license|package.json)$/i.test(name)
  )
  const sizes = await Promise.all(
    published.map((path) => pathBytes(join(core, path)))
  )
  return {
    ts0: sizes.reduce((total, bytes) => total + bytes, 0),
    minimal: await packageBytes([
      "quickjs-emscripten-core",
      "@jitl/quickjs-wasmfile-release-sync",
    ]),
    default: await packageBytes(["quickjs-emscripten"]),
  }
}

export { browserAssets, bundleSizes, installedSizes }
