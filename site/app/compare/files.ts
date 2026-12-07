import { readFileSync } from "node:fs"
import { resolve } from "node:path"

// Next runs the @ts0/site build from site/.
function readRepositoryFile(path: string): string {
  return readFileSync(resolve(process.cwd(), "..", path), "utf8")
}

export { readRepositoryFile }
