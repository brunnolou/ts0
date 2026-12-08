import { readFileSync } from "node:fs"
import { resolve } from "node:path"

const descriptions = {
  core: "Compile and run bounded TypeScript with explicit host capabilities.",
  react: "Stream validated TSX into a catalog of React components.",
  dom: "Grant a guest access to specific elements and atomic updates.",
  ai: "Drop-in AI SDK tools for running TypeScript and editing ts0 React views.",
  style: "Validate CSS declarations before applying them to a view.",
}

function packageData() {
  const root = resolve(process.cwd(), "..")
  const table = readFileSync(resolve(root, "README.md"), "utf8")
    .split("<!-- size-table:start -->")[1]
    ?.split("<!-- size-table:end -->")[0]
  return Object.entries(descriptions).map(([name, description]) => {
    const row = table
      ?.split("\n")
      .find((line) => line.includes("[`@ts0/" + name + "`]"))
    const size = row?.split("|")[2]?.trim()
    if (!size) {
      throw new Error("Missing documented size for " + name)
    }
    const { version } = JSON.parse(
      readFileSync(resolve(root, "packages", name, "package.json"), "utf8")
    ) as { version: string }
    return { name, description, version, size }
  })
}
export { packageData }
