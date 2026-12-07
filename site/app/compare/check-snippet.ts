import { execFileSync } from "node:child_process"
import { resolve } from "node:path"

function checkWithNode(script: string, ...args: string[]) {
  return (source: string) => {
    execFileSync(
      process.execPath,
      [resolve(process.cwd(), "..", script), ...args],
      {
        input: source,
        stdio: ["pipe", "inherit", "inherit"],
      }
    )
  }
}

export { checkWithNode }
