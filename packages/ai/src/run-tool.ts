import { Ts0Error } from "@ts0/core"
import type { Arg, Data, SourceSpan } from "@ts0/core"
import { z } from "zod"
import type { Tool } from "ai"

const runInput = z.strictObject({
  source: z.string(),
  exportName: z.string().min(1).optional(),
  args: z.array(z.unknown()).optional(),
})

type RunInput = z.infer<typeof runInput>
type RunOutput<Budget> =
  | { ok: true; value: Data; budget: Budget }
  | { ok: true; undefined: true; budget: Budget }
  | ReturnType<typeof runFailure>

type RunTool<Budget> = Tool<RunInput, RunOutput<Budget>> & {
  execute: NonNullable<Tool<RunInput, RunOutput<Budget>>["execute"]>
}

type PromptOptions = {
  readonly maxResultBytes?: number
  readonly promptIntro?: string
  readonly guestReference?: string
}

function runInstructions(
  name: string,
  capabilities: Readonly<Record<string, object>> | undefined,
  mode: string,
  options: PromptOptions
) {
  const available = Object.entries(capabilities ?? {}).map(
    ([module, bindings]) =>
      `- ${JSON.stringify(module)}: ${Object.keys(bindings).join(", ")}`
  )
  return [
    options.promptIntro,
    `Use ${name} to ${mode}. Pass source, a named export (optional when the source has one export), and positional args. Use the returned error and coordinates to repair the source.`,
    available.length > 0
      ? ["Available host imports:", ...available].join("\n")
      : "This tool has no host imports.",
    options.guestReference ??
      "Use named function exports, const/let, if/else, for…of, plain arrays and objects, and arrow callbacks. Use map/filter/reduce for collections. No ambient globals, dynamic imports, classes, or property assignment.",
  ]
    .filter(Boolean)
    .join("\n\n")
}

function entryExport(exports: readonly string[], requested = "default") {
  return requested === "default" && exports.length === 1
    ? exports[0]!
    : requested
}

function resultLimit(limit = 64 * 1024) {
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new RangeError("maxResultBytes must be a positive safe integer.")
  }
  return limit
}

function runFailure(code: string, message: string, span?: SourceSpan) {
  return {
    ok: false as const,
    error: { code, message, line: 1, column: 1, ...span },
  }
}

function runError(error: unknown) {
  return error instanceof Ts0Error
    ? runFailure(error.code, error.message, error.span)
    : runFailure("RUNTIME_ERROR", "Execution failed.")
}

function runResult<Budget>(
  value: Arg,
  budget: Budget,
  limit: number
): RunOutput<Budget> {
  const result =
    value === undefined
      ? { ok: true as const, undefined: true as const, budget }
      : { ok: true as const, value, budget }
  if (new TextEncoder().encode(JSON.stringify(result)).byteLength > limit) {
    return runFailure(
      "RESULT_TOO_LARGE",
      `Tool result exceeds ${limit} UTF-8 bytes. Return less data.`
    )
  }
  return result
}

// The core boundary validates each positional argument before guest execution.
function callArgs(args: unknown[] = []): readonly Arg[] {
  return args as readonly Arg[]
}

export {
  callArgs,
  entryExport,
  resultLimit,
  runError,
  runFailure,
  runInput,
  runInstructions,
  runResult,
}
export type { PromptOptions, RunTool }
