import { link } from "./link.js"
import {
  assertNotActiveGuest,
  createProgram,
  currentCallSpan,
  isReusableData,
  readCompileInputs,
} from "./boundary.js"
import {
  Ts0Error,
  type Arg,
  type CallMetrics,
  type CallResult,
  type CompileOptions,
  type Data,
  type HostFn,
  type ImportRef,
  type Limits,
  type Program,
  type SourceSpan,
  type Ts0ErrorCategory,
  type Ts0ErrorCode,
} from "./errors.js"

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
  Limits,
  Program,
  SourceSpan,
  Ts0ErrorCategory,
  Ts0ErrorCode,
}
