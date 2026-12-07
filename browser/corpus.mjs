import {
  asyncDifferentialSource,
  asyncDifferentialInput,
  asyncDifferentialHost,
} from "../packages/core/test/helpers/async-differential-case.ts"
import { differentialCases } from "../packages/core/test/helpers/differential-cases.ts"
import { memoryJournal } from "./memory-journal.mjs"

const caseInput = "\uA7CF"
const caseSource = "export const upper = (text: string) => text.toUpperCase()"

function runCorpus(compile) {
  const cases = Object.values(differentialCases).map(
    ({ source, exportName, inputs }) => {
      const program = compile(source)
      return {
        exportName,
        calls: inputs.map((args) => program.callWithMetrics(exportName, args)),
      }
    }
  )
  const casing = compile(caseSource).callWithMetrics("upper", [caseInput])
  return { cases, casing, nativeUpper: caseInput.toUpperCase() }
}

async function runAsyncCorpus(compileAsync, Ts0Error, loadDurable) {
  const identity = { runId: "browser-probe", scope: "browser-parity:v1" }
  const trace = []
  let waiting = true
  const program = compileAsync(
    `import { next } from "host"
     export async function task(input) {
       const value = await next(input)
       return await next(value)
     }`,
    {
      effects: {
        host: {
          async next(ctx, value) {
            if ("runId" in ctx) {
              trace.push([ctx.key, value])
              if (ctx.index === 1 && waiting) {
                return ctx.pending
              }
            }
            return value + 1
          },
        },
      },
    }
  )
  const value = await program.call("task", [40])

  const { createRun, runDurable } = await loadDurable()
  const initial = createRun(program, "task", [40], identity)
  const first = memoryJournal(identity, initial)
  const suspended = await runDurable(program, {
    ...identity,
    journal: initial,
    append: first.append,
  })
  waiting = false
  const saved = first.text()
  const resumed = memoryJournal(identity, saved)
  const completed = await runDurable(program, {
    ...identity,
    journal: saved,
    append: resumed.append,
  })

  const cases = []
  for (const [name, fails, limits] of [
    ["branching and loops", false],
    ["guest runtime error", true],
    ["effect cap", false, { maxEffects: 1 }],
  ]) {
    const host = asyncDifferentialHost(fails)
    const task = compileAsync(asyncDifferentialSource, {
      effects: { host: host.effects },
      limits,
    })
    const args = asyncDifferentialInput
    // The in-memory API exposes metrics for successful calls.
    const memory = await task.callWithMetrics("task", args).catch((error) => {
      if (!(error instanceof Ts0Error)) {
        throw error
      }
      return { code: error.code }
    })
    const memoryTrace = host.trace.splice(0)
    const run = { ...identity, runId: name }
    const journal = createRun(task, "task", args, run)
    const store = memoryJournal(run, journal)
    // The local cause carries a host-specific stack. Compare the guest receipt.
    const { cause: _cause, ...durable } = await runDurable(task, {
      ...run,
      journal,
      append: store.append,
    })
    cases.push({
      name,
      memory,
      memoryTrace,
      durable,
      durableTrace: host.trace,
      journal: store.text(),
    })
  }
  return {
    smoke: {
      value,
      suspended,
      completed,
      trace,
      saved,
      journal: resumed.text(),
    },
    cases,
  }
}

export { caseInput, runAsyncCorpus, runCorpus }
