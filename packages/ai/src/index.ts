import { compile } from "@ts0/core"
import type { CallMetrics, CompileOptions, HostFn } from "@ts0/core"
import { tool } from "ai"
import {
  callArgs,
  entryExport,
  resultLimit,
  runError,
  runInput,
  runInstructions,
  runResult,
} from "./run-tool.js"
import type { PromptOptions, RunTool } from "./run-tool.js"

type Ts0ToolsOptions = PromptOptions &
  Pick<CompileOptions, "limits" | "modules"> & {
    readonly imports?: Readonly<
      Record<string, Readonly<Record<string, HostFn>>>
    >
  }

function createTs0Tools(options: Ts0ToolsOptions = {}): {
  tools: { run_ts: RunTool<CallMetrics> }
  instructions: string
} {
  const { imports, limits, modules } = options
  const maxBytes = resultLimit(options.maxResultBytes)
  const compileOptions = {
    imports:
      imports &&
      Object.fromEntries(
        Object.entries(imports).map(([name, bindings]) => [
          name,
          { ...bindings },
        ])
      ),
    limits: limits && { ...limits },
    modules: modules && { ...modules },
  }
  const description =
    "Compile and run bounded synchronous TypeScript with the host's granted imports."
  return {
    tools: {
      run_ts: tool({
        description,
        inputSchema: runInput,
        execute({ source, exportName, args }) {
          try {
            const program = compile(source, compileOptions)
            const { value, metrics } = program.callWithMetrics(
              entryExport(program.exports, exportName),
              callArgs(args)
            )
            return runResult(value, metrics, maxBytes)
          } catch (error) {
            return runError(error)
          }
        },
      }),
    },
    instructions: runInstructions(
      "run_ts",
      imports,
      "run synchronous TypeScript",
      options
    ),
  }
}

export { createTs0Tools }
export type { Ts0ToolsOptions }
