import { link } from "./link.js"
import {
  assertNotActiveGuest,
  createProgram,
  currentCallSpan,
  isReusableData,
  readCompileInputs,
} from "./boundary.js"
import { Ts0Error } from "./errors.js"
import type { CompileOptions, Program } from "./errors.js"

/**
 * Compiles ts0 source code into an isolated, deterministic, fuel- and
 * memory-metered `Program` ready for synchronous execution.
 * @experimental
 */
function compile(source: string, options?: CompileOptions): Program {
  assertNotActiveGuest()
  const inputs = readCompileInputs(source, options)
  const { bound, modules } = link(inputs)
  return createProgram(source, bound, inputs.limits, inputs.imports, modules)
}

export { compile, currentCallSpan, isReusableData, Ts0Error }
export type {
  Arg,
  CallMetrics,
  CallResult,
  CompileOptions,
  Data,
  HostFn,
  ImportRef,
  JsxElementSpan,
  Limits,
  Program,
  SourceSpan,
  Ts0ErrorCategory,
  Ts0ErrorCode,
} from "./errors.js"
