import { Ts0Error } from "../../src/index.js"

const prototypes = [
  Object.prototype,
  Array.prototype,
  Function.prototype,
  String.prototype,
]

function prototypeKeys(): PropertyKey[][] {
  return prototypes.map((prototype) => Reflect.ownKeys(prototype))
}

function assertPrototypeKeys(
  before: readonly (readonly PropertyKey[])[]
): void {
  for (let i = 0; i < prototypes.length; i++) {
    const after = Reflect.ownKeys(prototypes[i])
    if (
      after.length !== before[i]!.length ||
      after.some((key, index) => key !== before[i]![index])
    ) {
      throw new Error(`Host prototype ${i} changed`)
    }
  }
}

function assertFrozenPlainData(value: unknown, seen = new Set<object>()): void {
  if (value === null || typeof value !== "object") {
    if (
      typeof value === "function" ||
      typeof value === "symbol" ||
      typeof value === "bigint" ||
      (typeof value === "number" && !Number.isFinite(value))
    ) {
      throw new Error(`Non-data result: ${typeof value}`)
    }
    return
  }
  if (seen.has(value)) {
    return
  }
  seen.add(value)
  const expected = Array.isArray(value) ? Array.prototype : Object.prototype
  if (Object.getPrototypeOf(value) !== expected || !Object.isFrozen(value)) {
    throw new Error("Result is not frozen plain data")
  }
  for (const child of Object.values(value)) {
    assertFrozenPlainData(child, seen)
  }
}

function securityAttempt(
  run: () => unknown
): { value: unknown; error?: never } | { error: Ts0Error; value?: never } {
  const before = prototypeKeys()
  let result:
    { value: unknown; error?: never } | { error: Ts0Error; value?: never }
  try {
    result = { value: run() }
  } catch (error) {
    if (!(error instanceof Ts0Error)) {
      throw new Error("Unexpected non-Ts0Error", { cause: error })
    }
    result = { error }
  } finally {
    assertPrototypeKeys(before)
  }
  if (!("error" in result)) {
    assertFrozenPlainData(result.value)
  }
  return result
}

export {
  assertFrozenPlainData,
  assertPrototypeKeys,
  prototypeKeys,
  securityAttempt,
}
