# Run model-written programs

Use `@ts0/core` when the guest returns data: a scoring rule, a filter, a transform, a computed field. `node_modules/@ts0/core/README.md` has the full API.

## Steps

1. **Write the contract first.** Name the export, the argument shape and the return shape as TypeScript types. The prompt shows them to the model, and the host decodes against them.
2. **Compile once, call many times.** `compile(source, { imports, limits })` parses, binds and checks the source, then returns a `Program`. Reuse it for every call with new data.
3. **Grant only what the job needs.** `imports: { "@host/math": { clamp } }` makes `import { clamp } from "@host/math"` callable. Each import is a synchronous function that receives decoded data and returns plain data: no functions, cycles, `NaN` or infinities. Validate its arguments. After compiling, `program.imports` lists the imports the source references, so the host can refuse a source or show the user what it will use.
4. **Size the limits.** `limits: { maxSourceLength, maxFuel, maxMemory }`. The defaults are 65,536 characters, 100,000 fuel and 65,536 memory units, and the hard ceilings are 262,144, 1,000,000 and 524,288. A small rule fits in a few thousand fuel. An unknown option name raises `INVALID_LIMIT`.
5. **Check the export, call it, decode the result.** `program.exports` lists the exported functions. `program.call(name, args)` returns deeply frozen data. Decode it in host code before using it.
6. **Measure.** `program.callWithMetrics(name, args)` returns `{ value, metrics }` with `fuelUsed`, `maxFuel`, `peakMemory` and `maxMemory`. A call that hits a limit throws and carries no metrics, so keep the last successful call's metrics for feedback.
7. **Handle errors.** Every ts0 failure is a `Ts0Error` with a `code`, a `category` and, when known, a 1-based `span` of `{ line, column }`. An exception thrown inside a host import propagates unchanged: don't forward its message to the model if it can hold internal details.

<!-- consumer: skill-run-program.ts -->

```ts
import { compile, Ts0Error, type CallMetrics } from "@ts0/core"

type Ticket = { impact: number; urgency: number }

function compileRule(source: string) {
  const program = compile(source, {
    imports: {
      "@host/math": {
        clamp: (value, min, max) =>
          Math.min(Math.max(Number(value), Number(min)), Number(max)),
      },
    },
    limits: { maxSourceLength: 4_096, maxFuel: 5_000, maxMemory: 2_048 },
  })
  if (!program.exports.includes("priority")) {
    throw new Error('The rule must export a function named "priority".')
  }
  return (ticket: Ticket): { value: number; metrics: CallMetrics } => {
    const { value, metrics } = program.callWithMetrics("priority", [ticket])
    if (typeof value !== "number") {
      throw new Error("priority must return a number.")
    }
    return { value, metrics }
  }
}

function describeFailure(error: unknown): string {
  if (!(error instanceof Ts0Error)) {
    return "The rule failed in the host."
  }
  const at = error.span ? ` at ${error.span.line}:${error.span.column}` : ""
  return `${error.code}${at}: ${error.message}`
}

export { compileRule, describeFailure }
```

## What a guest can't do

- **Wait.** Root calls are synchronous. An import that returns a promise fails with `PROMISE_FORBIDDEN`, after the host function has already run. Use `compileAsync` ([async-dom-style.md](async-dom-style.md)).
- **Call back in.** A synchronous host import cannot call ts0 again (`REENTRY_FORBIDDEN`). Return data and call again, or grant an async effect, which may call ts0.
- **Keep state between calls.** A program has no top-level `let` and its constants cannot call functions. The host owns state and passes it in.
- **Load arbitrary code.** Synchronous guest imports resolve to exact keys in the host’s `modules` source record or its host grants.

The [guest reference](guest-reference.md) lists the syntax and built-ins, and [limitations.md](limitations.md) lists the rest.

## Untrusted input

Arguments and import replies must be decoded data, never host objects or Proxies. Cap payload bytes at the transport before decoding, and cap members and entries while decoding when the decoder supports it. The engine's memory ledger counts its own units, so a huge decoded object can cost host memory before ts0 rejects it.
