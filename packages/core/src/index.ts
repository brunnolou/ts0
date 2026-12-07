import { bind } from "./bind.js"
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
import { parse } from "./parse.js"
import { scan } from "./scan.js"

/**
 * Compiles ts0 source code into an isolated, deterministic, fuel- and
 * memory-metered `Program` ready for synchronous execution.
 * @experimental
 */
function compile(source: string, options?: CompileOptions): Program {
  assertNotActiveGuest()
  const { limits, imports, implicit, jsx } = readCompileInputs(source, options)
  const scanned = scan(source, limits, jsx)
  const parsed = parse(source, scanned, limits, jsx)
  const bound = bind(source, parsed, imports.allowed, implicit, imports.jsx)
  return createProgram(source, bound, limits, imports)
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
