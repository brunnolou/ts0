import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

const descriptions: Record<string, string> = {
  core: "Compile and run bounded TypeScript with explicit host capabilities.",
  react: "Stream validated TSX into a catalog of React components.",
  dom: "Grant a guest access to specific elements and atomic updates.",
  ai: "Drop-in AI SDK tools for running TypeScript and editing ts0 React views.",
  style: "Validate CSS declarations before applying them to a view.",
  "ui-sdk":
    "Catalog of 54 accessible UI SDK families and bounded guest definePrimitive() behaviors.",
}

function packageData() {
  const root = resolve(process.cwd(), "..")
  const reports: { pkg: string; name: string; gzBytes: number }[] = JSON.parse(
    execFileSync(
      process.execPath,
      [resolve(root, "benchmark/package-sizes.mjs")],
      {
        encoding: "utf8",
      }
    )
  )
  return reports
    .filter(({ pkg, name }) => name === `@ts0/${pkg}`)
    .map(({ pkg: name, gzBytes }) => {
      const manifest: { version: string; description: string } = JSON.parse(
        readFileSync(resolve(root, "packages", name, "package.json"), "utf8")
      )
      return {
        name,
        gzBytes,
        version: manifest.version,
        description: descriptions[name] ?? manifest.description,
        href:
          name === "ui-sdk"
            ? "/ui-sdk/"
            : Object.hasOwn(descriptions, name)
              ? `/docs/#${name}`
              : `https://github.com/brunnolou/ts0/tree/main/packages/${name}`,
      }
    })
}
export { packageData }
