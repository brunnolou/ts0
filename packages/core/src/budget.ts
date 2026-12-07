import {
  type DiagnosticSource,
  makeError,
  MAX_STACK_HEIGHT,
  MAX_VALUE_DEPTH,
  type ResolvedLimits,
} from "./errors.js"

/** Unified fuel / memory / stack ledger shared by one guest execution. */
type Budget = {
  readonly maxFuel: number
  readonly fuelUsed: number
  readonly maxMemory: number
  readonly peakMemory: number
  readonly maxValueDepth: number
  readonly fuelLeft: number
  readonly memoryLeft: number
  readonly stackLeft: number
  chargeFuel(cost?: number, source?: DiagnosticSource, offset?: number): void
  chargeMemory(units: number, source?: DiagnosticSource, offset?: number): void
  releaseMemory(units: number): void
  reserveString(len: number, source?: DiagnosticSource, offset?: number): void
  enterStack(height: number, source?: DiagnosticSource, offset?: number): void
  leaveStack(height: number): void
}

function isCount(n: number): boolean {
  return typeof n === "number" && Number.isFinite(n) && n >= 0
}

class Ledger implements Budget {
  readonly maxFuel: number
  readonly maxMemory: number
  readonly maxValueDepth: number
  #fuel: number
  #memory: number
  #peakMemory = 0
  #stack: number

  constructor(limits: ResolvedLimits) {
    this.maxFuel = limits.maxFuel
    this.maxMemory = limits.maxMemory
    this.maxValueDepth = MAX_VALUE_DEPTH
    this.#fuel = limits.maxFuel
    this.#memory = limits.maxMemory
    this.#stack = MAX_STACK_HEIGHT
  }

  get fuelLeft(): number {
    return this.#fuel
  }

  get fuelUsed(): number {
    return this.maxFuel - this.#fuel
  }

  get peakMemory(): number {
    return this.#peakMemory
  }

  get memoryLeft(): number {
    return this.#memory
  }

  get stackLeft(): number {
    return this.#stack
  }

  chargeFuel(cost = 1, source?: DiagnosticSource, offset?: number): void {
    if (!isCount(cost)) {
      throw makeError("INTERNAL_ERROR", "Invalid fuel charge.", source, offset)
    }
    this.#fuel -= cost
    if (this.#fuel < 0) {
      this.#fuel = 0
      throw makeError("FUEL_EXCEEDED", "Fuel limit exceeded.", source, offset)
    }
  }

  chargeMemory(
    units: number,
    source?: DiagnosticSource,
    offset?: number
  ): void {
    if (!isCount(units) || units > this.#memory) {
      throw makeError("MEMORY_LIMIT", "Memory limit exceeded.", source, offset)
    }
    this.#memory -= units
    this.#peakMemory = Math.max(this.#peakMemory, this.maxMemory - this.#memory)
  }

  releaseMemory(units: number): void {
    if (!isCount(units)) {
      return
    }
    this.#memory = Math.min(this.maxMemory, this.#memory + units)
  }

  reserveString(len: number, source?: DiagnosticSource, offset?: number): void {
    if (!isCount(len)) {
      throw makeError("MEMORY_LIMIT", "Invalid string length.", source, offset)
    }
    this.chargeMemory(Math.max(1, len), source, offset)
  }

  enterStack(height: number, source?: DiagnosticSource, offset?: number): void {
    if (!isCount(height)) {
      throw makeError("INTERNAL_ERROR", "Invalid stack height.", source, offset)
    }
    if (height > this.#stack) {
      throw makeError(
        "STACK_OVERFLOW",
        "Maximum call stack height exceeded.",
        source,
        offset
      )
    }
    this.#stack -= height
  }

  leaveStack(height: number): void {
    this.#stack = Math.min(MAX_STACK_HEIGHT, this.#stack + height)
  }
}

/** Creates a fresh ledger for one guest execution from validated limits. */
function createBudget(limits: ResolvedLimits): Budget {
  return new Ledger(limits)
}

export { createBudget }
export type { Budget }
