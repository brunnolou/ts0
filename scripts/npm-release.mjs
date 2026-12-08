import { execFileSync } from "node:child_process"
import { accessSync, readFileSync } from "node:fs"
import { join } from "node:path"

const registry = "https://registry.npmjs.org"
const packageDirectories = ["core", "react", "dom", "style", "ai"]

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

async function readRelease(tarballDir) {
  return Promise.all(
    packageDirectories.map(async (directory) => {
      const { name, version } = JSON.parse(
        readFileSync(
          new URL(`../packages/${directory}/package.json`, import.meta.url),
          "utf8"
        )
      )
      const metadata = await readRegistry(name)
      return {
        spec: `${name}@${version}`,
        published: Object.hasOwn(metadata.versions, version),
        latest: metadata["dist-tags"].latest === version,
        tarball:
          tarballDir && join(tarballDir, `ts0-${directory}-${version}.tgz`),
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

if (import.meta.main) {
  const tarballDir = process.argv[2]
  const release = await readRelease(tarballDir)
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

export { publishRelease }
