import { randomUUID } from "node:crypto"
import {
  closeSync,
  existsSync,
  fsyncSync,
  linkSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import { join } from "node:path"

/** A local store for the demo. Each immutable revision is published with an atomic link. */
function fileStore(directory) {
  mkdirSync(directory, { recursive: true })

  function read() {
    const revisions = readdirSync(directory)
      .filter((name) => /^\d+\.json$/.test(name))
      .map((name) => Number(name.slice(0, -5)))
    if (revisions.length === 0) {
      return undefined
    }
    const revision = Math.max(...revisions)
    return {
      revision,
      state: JSON.parse(
        readFileSync(join(directory, `${revision}.json`), "utf8")
      ),
    }
  }

  function compareAndSwap(previous, state) {
    const next = join(directory, `${previous + 1}.json`)
    const temp = join(directory, `pending-${randomUUID()}`)
    const fd = openSync(temp, "wx", 0o600)
    try {
      try {
        writeFileSync(fd, JSON.stringify(state))
        fsyncSync(fd)
      } finally {
        closeSync(fd)
      }
      linkSync(temp, next)
      return true
    } catch (error) {
      if (error.code === "EEXIST" && existsSync(next)) {
        return false
      }
      throw error
    } finally {
      unlinkSync(temp)
    }
  }

  function update(change) {
    for (let attempt = 0; attempt < 16; attempt++) {
      const current = read()
      if (!current) {
        throw new Error("Initialize the demo first.")
      }
      const result = change(current.state)
      if (compareAndSwap(current.revision, current.state)) {
        return result
      }
    }
    throw new Error("Store contention exceeded the demo's attempt limit.")
  }

  return { read, update, initialize: (state) => compareAndSwap(-1, state) }
}

export { fileStore }
