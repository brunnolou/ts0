import type { Effect } from "../../src/async.js"
import type { Arg } from "../../src/index.js"

const asyncDifferentialSource = `
    import { read as load, write } from "host"
    function sum(a, b) { return a + b }
    export async function task(input) {
      let total = 0
      for (const id of input.ids) {
        const row = await load(id)
        if (row === null) { return row.value }
        const { amount = sum(1, 2) } = row
        switch (id) {
          case 0:
            continue
          case 1:
            total = sum(total, amount)
          default:
            total = await write(id, total)
        }
      }
      return { total }
    }
  `
const asyncDifferentialInput = [{ ids: [0, 1, 1, 2] }] as const

function asyncDifferentialHost(fails: boolean) {
  const trace: (readonly [string, ...Arg[]])[] = []
  const effects: Record<string, Effect> = {
    read: (_ctx, id) => {
      trace.push(["read", id])
      return fails && id === 2 ? null : {}
    },
    write: async (_ctx, id, n) => {
      trace.push(["write", id, n])
      return n
    },
  }
  return { trace, effects }
}

export {
  asyncDifferentialSource,
  asyncDifferentialInput,
  asyncDifferentialHost,
}
