import { compile, Ts0Error } from "@ts0/core"
import type { Arg, Limits, Ts0ErrorCode } from "@ts0/core"

type EscapeProbe = {
  readonly id: string
  readonly label: string
  readonly source: string
  readonly expectedCode: Ts0ErrorCode
  readonly args?: readonly Arg[]
  readonly limits?: Limits
}

type EscapeProbeResult = {
  readonly id: string
  readonly label: string
  readonly source: string
  readonly blocked: boolean
  readonly errorCode: string | null
  readonly errorCategory: string | null
  readonly message: string
  readonly durationMs: number
}

const ESCAPE_PROBES: readonly EscapeProbe[] = Object.freeze([
  {
    id: "network-exfiltration",
    label: "Network exfiltration (fetch)",
    source: 'export function probe() { return fetch("/api/secrets") }',
    expectedCode: "UNKNOWN_IDENTIFIER",
  },
  {
    id: "cookie-theft",
    label: "DOM and cookie theft (window.document.cookie)",
    source: "export function probe() { return window.document.cookie }",
    expectedCode: "UNKNOWN_IDENTIFIER",
  },
  {
    id: "process-env",
    label: "Host globals and secrets (globalThis.process.env)",
    source:
      "export function probe() { return globalThis.process.env.OPENAI_API_KEY }",
    expectedCode: "UNKNOWN_IDENTIFIER",
  },
  {
    id: "fuel-exhaustion",
    label: "Fuel exhaustion (nested loop bomb)",
    source:
      "export function probe(items: number[]) { let acc = 0; for (const a of items) { for (const b of items) { for (const c of items) { acc = acc + a + b + c } } } return acc }",
    expectedCode: "FUEL_EXCEEDED",
    args: [Array.from({ length: 30 }, (_, index) => index)],
    limits: { maxFuel: 5_000 },
  },
])

function runProbe(probe: EscapeProbe): EscapeProbeResult {
  const base = { id: probe.id, label: probe.label, source: probe.source }
  const start = performance.now()
  try {
    const program = compile(
      probe.source,
      probe.limits ? { limits: probe.limits } : undefined
    )
    const value = program.call("probe", probe.args ?? [])
    return {
      ...base,
      blocked: false,
      errorCode: null,
      errorCategory: null,
      message: `Probe escaped and returned ${JSON.stringify(value)}.`,
      durationMs: performance.now() - start,
    }
  } catch (error) {
    const durationMs = performance.now() - start
    if (error instanceof Ts0Error) {
      return {
        ...base,
        blocked: true,
        errorCode: error.code,
        errorCategory: error.category,
        message: error.message,
        durationMs,
      }
    }
    // A host exception is not a clean fail-closed rejection: report it.
    return {
      ...base,
      blocked: false,
      errorCode: null,
      errorCategory: null,
      message: `Unexpected host error: ${String(error)}`,
      durationMs,
    }
  }
}

/** Runs every probe in-process with zero host grants. Never throws. */
function runEscapeTests(): readonly EscapeProbeResult[] {
  return Object.freeze(ESCAPE_PROBES.map(runProbe))
}

export { ESCAPE_PROBES, runEscapeTests }
export type { EscapeProbe, EscapeProbeResult }
