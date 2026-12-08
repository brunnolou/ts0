import { execFileSync, spawnSync } from "node:child_process"
import { accessSync, readFileSync } from "node:fs"
import { join } from "node:path"

const registry = "https://registry.npmjs.org"
const packageDirectories = [
  "core",
  "ts0",
  "react",
  "dom",
  "style",
  "ai",
  "ui-sdk",
]

async function readRegistry(name) {
  const response = await fetch(`${registry}/${encodeURIComponent(name)}`, {
    headers: { accept: "application/vnd.npm.install-v1+json" },
    signal: AbortSignal.timeout(30_000),
  })
  if (response.status === 404) {
    throw new Error(`${name} needs a first publish and a trusted publisher.`)
  }
  if (!response.ok) {
    throw new Error(
      `Could not read ${name} from npm (HTTP ${response.status}).`
    )
  }
  return response.json()
}

function releaseMatchesMain(packages, cwd = process.cwd()) {
  const ancestry = spawnSync(
    "git",
    ["merge-base", "--is-ancestor", "HEAD", "FETCH_HEAD"],
    { cwd, encoding: "utf8" }
  )
  if (ancestry.status === 1) {
    return false
  }
  if (ancestry.status !== 0) {
    throw new Error(`Could not check main ancestry: ${ancestry.stderr ?? ""}`, {
      cause: ancestry.error,
    })
  }
  return packages.every(({ path, version }) => {
    const manifestOnMain = JSON.parse(
      execFileSync("git", ["show", `FETCH_HEAD:${path}`], {
        cwd,
        encoding: "utf8",
      })
    )
    return manifestOnMain.version === version
  })
}

async function readRelease(packages, tarballDir) {
  return Promise.all(
    packages.map(async ({ name, version }) => {
      const metadata = await readRegistry(name)
      const archive = `${name.replace(/^@/, "").replace("/", "-")}-${version}.tgz`
      return {
        spec: `${name}@${version}`,
        published: Object.hasOwn(metadata.versions, version),
        latest: metadata["dist-tags"].latest === version,
        tarball: tarballDir && join(tarballDir, archive),
      }
    })
  )
}

function publishRelease(release, npm) {
  for (const { published, tarball } of release) {
    if (!published) {
      accessSync(tarball)
    }
  }

  for (const { published, tarball } of release) {
    if (!published) {
      npm(["publish", tarball, "--access", "public", "--tag", "beta"])
    }
  }

  for (const { latest, spec } of release) {
    if (!latest) {
      npm(["dist-tag", "add", spec, "latest"])
    }
  }
}

async function run() {
  const tarballDir = process.argv[2]
  const packages = packageDirectories.map((directory) => {
    const path = `packages/${directory}/package.json`
    const { name, version } = JSON.parse(readFileSync(path, "utf8"))
    return { path, name, version }
  })
  if (!releaseMatchesMain(packages)) {
    console.error("The tested commit's package versions are no longer on main.")
    if (!tarballDir) {
      console.log(false)
    }
    return
  }

  const release = await readRelease(packages, tarballDir)
  if (tarballDir) {
    publishRelease(release, (args) => {
      execFileSync("npm", [...args, "--registry", registry], {
        stdio: "inherit",
      })
    })
  } else {
    console.log(release.some(({ latest, published }) => !latest || !published))
  }
}

if (import.meta.main) {
  await run()
}

export { publishRelease, releaseMatchesMain }
