import { compileAsync } from "@ts0/core/async"
import type { AsyncCompileOptions, TaskMetrics } from "@ts0/core/async"
import { tool } from "ai"
import {
  callArgs,
  entryExport,
  resultLimit,
  runError,
  runFailure,
  runInput,
  runInstructions,
  runResult,
} from "./run-tool.js"
import type { PromptOptions, RunTool } from "./run-tool.js"

type Ts0AsyncToolsOptions = PromptOptions &
  Pick<AsyncCompileOptions, "effects" | "limits"> & {
    readonly modules?: Readonly<Record<string, string>>
  }

function createTs0AsyncTools(options: Ts0AsyncToolsOptions = {}): {
  tools: { run_ts_async: RunTool<TaskMetrics> }
  instructions: string
} {
  const { effects, limits, modules } = options
  if (modules && Object.keys(modules).length > 0) {
    throw new TypeError("compileAsync does not support guest modules.")
  }
  const maxBytes = resultLimit(options.maxResultBytes)
  const compileOptions = {
    effects:
      effects &&
      Object.fromEntries(
        Object.entries(effects).map(([name, bindings]) => [
          name,
          { ...bindings },
        ])
      ),
    limits: limits && { ...limits },
  }
  return {
    tools: {
      run_ts_async: tool({
        description:
          "Run bounded TypeScript with host-registered async effects. Await each effect as its own statement in the exported async task.",
        inputSchema: runInput,
        async execute({ source, exportName, args }, execution) {
          const signal = execution?.abortSignal
          try {
            const task = compileAsync(source, compileOptions)
            const { value, metrics } = await task.callWithMetrics(
              entryExport(task.exports, exportName),
              callArgs(args),
              { signal }
            )
            return runResult(value, metrics, maxBytes)
          } catch (error) {
            return signal?.aborted
              ? runFailure("TASK_ABORTED", "Task activation aborted.")
              : runError(error)
          }
        },
      }),
    },
    instructions: runInstructions(
      "run_ts_async",
      effects,
      "run TypeScript in an exported async task. Await each effect as its own statement, `const r = await effect(...)`, in the task body, never in map callbacks or helpers",
      options
    ),
  }
}

export { createTs0AsyncTools }
export type { Ts0AsyncToolsOptions }
