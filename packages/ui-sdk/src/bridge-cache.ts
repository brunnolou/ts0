import type { Data } from "@ts0/core"
import type { GuestRecord } from "./bridge-validation.js"

const maxEntries = 512
const maxKeyLength = 16_384

function cacheKey(value: Data): string {
  return JSON.stringify(value, (_key, value: unknown) => {
    if (typeof value === "number" && Object.is(value, -0)) {
      return "-0"
    }
    return typeof value === "string" ? `s:${value}` : value
  })
}

function sameState(previous: GuestRecord, next: GuestRecord) {
  const keys = Object.keys(previous)
  const nextKeys = Object.keys(next)
  return (
    keys.length === nextKeys.length &&
    keys.every(
      (key, index) =>
        key === nextKeys[index] && Object.is(previous[key], next[key])
    )
  )
}

function createStateCache() {
  let snapshot: GuestRecord | undefined
  const entries = new Map<string, unknown>()
  return function memo<T>(
    state: GuestRecord,
    input: Data,
    calculate: () => T
  ): T {
    if (!snapshot || !sameState(snapshot, state)) {
      entries.clear()
      snapshot = state
    }
    const key = cacheKey(input)
    if (key.length > maxKeyLength) {
      return calculate()
    }
    if (entries.has(key)) {
      return entries.get(key) as T
    }
    const value = calculate()
    if (entries.size >= maxEntries) {
      entries.delete(entries.keys().next().value!)
    }
    entries.set(key, value)
    return value
  }
}

export { createStateCache }
