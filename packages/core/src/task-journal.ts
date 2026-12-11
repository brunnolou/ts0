import { readJournal, utf8Size, type JournalData } from "./journal-io.js"
import { DurableError, type Metrics } from "./task-types.js"
import {
  isVMArray,
  isVMRecord,
  vmRecordEntries,
  type VMValue,
} from "./value.js"

const FORMAT = 1
const ENGINE = 7
const MAX_BYTES = 8 * 1024 * 1024
type Wire = null | boolean | number | string | readonly Wire[]
type Manifest = readonly [
  format: number,
  engine: number,
  source: string,
  exportName: string,
  inputs: readonly Wire[],
  grants: Wire,
  jsx: boolean,
  limits: Wire,
  runId: string,
  scope: string,
]
type Definition = Pick<Manifest, 0 | 1 | 2 | 5 | 6 | 7 | 8 | 9>
type Reply = readonly ["effect", string, string, number, readonly Wire[], Wire]
type Terminal =
  | readonly ["done", Wire, Metrics]
  | readonly ["failed", string, string, number | null, number | null, Metrics]
type JournalRecord = Reply | Terminal
const limitMessage = "Journal exceeds its byte or entry limit."

function recordBytes(record: JournalData): number {
  return 1 + utf8Size(JSON.stringify(record))
}

function limitReceipt(counts: Metrics): Terminal {
  return ["failed", "JOURNAL_LIMIT", limitMessage, null, null, counts]
}

function terminalReserve(): number {
  const largest = Number.MAX_SAFE_INTEGER
  return recordBytes(limitReceipt([largest, largest, largest]))
}

function badJournal(message = "Malformed task journal."): never {
  throw new DurableError("JOURNAL_INVALID", message)
}

function journalLimit(): never {
  throw new DurableError("JOURNAL_LIMIT", limitMessage)
}

function list(value: JournalData | undefined): value is readonly JournalData[] {
  return Array.isArray(value)
}

function frozen<T extends Wire>(value: T): T {
  if (Array.isArray(value)) {
    value.forEach(frozen)
    Object.freeze(value)
  }
  return value
}

/** Counts encoded bytes before building larger containers. */
function encodeValues(
  values: readonly VMValue[],
  limit = MAX_BYTES
): readonly Wire[] {
  let left = limit
  const charge = (units: number): void => {
    left -= units
    if (left < 0) {
      journalLimit()
    }
  }
  const scalar = (value: string | number | boolean | null): Wire => {
    if (typeof value === "number" && !Number.isFinite(value)) {
      return badJournal("Cannot encode a non-finite value.")
    }
    if (typeof value === "string" && value.length > left) {
      return journalLimit()
    }
    charge(utf8Size(JSON.stringify(value)))
    return value
  }
  function encode(value: VMValue): Wire {
    if (value === undefined || Object.is(value, -0)) {
      charge(5)
      return value === undefined ? ["u"] : ["z"]
    }
    if (value === null || typeof value !== "object") {
      return scalar(value)
    }
    charge(5)
    if (isVMArray(value)) {
      return [
        "a",
        ...value.elements.map((child) => {
          charge(1)
          return encode(child)
        }),
      ]
    }
    if (isVMRecord(value)) {
      const entries: Wire[] = ["o"]
      for (const [key, child] of vmRecordEntries(value)) {
        if (child !== undefined) {
          charge(4)
          entries.push([scalar(key), encode(child)])
        }
      }
      return entries
    }
    return badJournal("Cannot encode a guest closure.")
  }
  charge(2)
  return values.map((value, i) => {
    if (i !== 0) {
      charge(1)
    }
    return encode(value)
  })
}

function encodeValue(value: VMValue, limit: number): Wire {
  // The list wrapper is absent from a single encoded reply or result.
  return encodeValues([value], limit + 2)[0]!
}

function decodeValue(value: JournalData, depth = 0): unknown {
  if (!list(value)) {
    if (
      value === null ||
      typeof value === "string" ||
      typeof value === "boolean" ||
      (typeof value === "number" &&
        Number.isFinite(value) &&
        !Object.is(value, -0))
    ) {
      return value
    }
    return badJournal()
  }
  if (depth > 48) {
    return badJournal("Journal value is nested too deeply.")
  }
  const [kind, ...fields] = value
  if (kind === "u" || kind === "z") {
    if (fields.length !== 0) {
      return badJournal()
    }
    return kind === "u" ? undefined : -0
  }
  if (kind === "a") {
    return fields.map((child) => {
      const item = decodeValue(child, depth + 1)
      return item === undefined ? badJournal() : item
    })
  }
  if (kind === "o") {
    const entries = new Map<string, unknown>()
    for (const pair of fields) {
      if (
        !list(pair) ||
        pair.length !== 2 ||
        typeof pair[0] !== "string" ||
        pair[0] === "__proto__" ||
        entries.has(pair[0])
      ) {
        return badJournal()
      }
      const child = decodeValue(pair[1]!, depth + 1)
      if (child === undefined) {
        return badJournal()
      }
      entries.set(pair[0], child)
    }
    const result = Object.fromEntries(entries)
    const order = [...entries.keys()]
    if (Object.keys(result).some((key, index) => key !== order[index])) {
      return badJournal("Journal record keys are out of order.")
    }
    return result
  }
  return badJournal()
}

const definitionFields = [
  [0, "JOURNAL_FORMAT"],
  [1, "JOURNAL_ENGINE"],
  [2, "JOURNAL_SOURCE"],
  [5, "JOURNAL_EFFECTS"],
  [6, "JOURNAL_SETTINGS"],
  [7, "JOURNAL_LIMITS"],
  [8, "JOURNAL_RUN"],
  [9, "JOURNAL_SCOPE"],
] as const

function sameWire(actual: JournalData | undefined, expected: Wire): boolean {
  if (!list(expected)) {
    return Object.is(actual, expected)
  }
  return (
    list(actual) &&
    actual.length === expected.length &&
    expected.every((value, index) => sameWire(actual[index], value))
  )
}

function readHistory(text: string, expected: Definition, maxEffects: number) {
  const data = readJournal(text, MAX_BYTES)
  if (
    !list(data) ||
    data.length === 0 ||
    !list(data[0]) ||
    data[0].length !== 10
  ) {
    return badJournal("Expected a manifest followed by journal records.")
  }
  const header = data[0]
  for (const [index, code] of definitionFields) {
    if (!sameWire(header[index], expected[index])) {
      throw new DurableError(
        code,
        "The journal does not match the pinned task definition."
      )
    }
  }
  const exportName = header[3]
  if (typeof exportName !== "string") {
    throw new DurableError(
      "JOURNAL_EXPORT",
      "Expected a task export in the manifest."
    )
  }
  const input = header[4]
  let args: unknown[]
  try {
    if (!list(input)) {
      return badJournal()
    }
    args = input.map((value) => decodeValue(value))
  } catch {
    throw new DurableError(
      "JOURNAL_INPUT",
      "Expected canonical task arguments in the manifest."
    )
  }
  const recordCount = data.length - 1
  if (recordCount > maxEffects + 1) {
    return journalLimit()
  }
  const records = data.slice(1)
  let terminal: Terminal | undefined
  const replies: Reply[] = []
  for (const [index, entry] of records.entries()) {
    if (!list(entry)) {
      return badJournal()
    }
    if (entry[0] === "effect") {
      if (
        entry.length !== 6 ||
        typeof entry[1] !== "string" ||
        typeof entry[2] !== "string" ||
        !Number.isSafeInteger(entry[3]) ||
        (entry[3] as number) < 0 ||
        !list(entry[4])
      ) {
        return badJournal()
      }
      if (index >= maxEffects) {
        return journalLimit()
      }
      entry[4].forEach((value) => decodeValue(value))
      decodeValue(entry[5]!)
      replies.push(entry as Reply)
      continue
    }
    const metrics = entry[entry.length - 1]
    if (
      index !== records.length - 1 ||
      !list(metrics) ||
      metrics.length !== 3 ||
      metrics.some(
        (number) =>
          typeof number !== "number" ||
          !Number.isSafeInteger(number) ||
          number < 0
      ) ||
      metrics[2] !== replies.length
    ) {
      return badJournal("Invalid terminal journal record.")
    }
    if (entry[0] === "done" && entry.length === 3) {
      decodeValue(entry[1]!)
    } else if (
      entry[0] !== "failed" ||
      entry.length !== 6 ||
      typeof entry[1] !== "string" ||
      typeof entry[2] !== "string" ||
      !entry
        .slice(3, 5)
        .every(
          (part) =>
            part === null ||
            (typeof part === "number" && Number.isSafeInteger(part) && part > 0)
        )
    ) {
      return badJournal()
    }
    terminal = entry as Terminal
  }
  const bytes =
    2 +
    utf8Size(JSON.stringify(header)) +
    records.reduce<number>((total, entry) => total + recordBytes(entry), 0)
  if (bytes > MAX_BYTES - (terminal ? 0 : terminalReserve())) {
    return journalLimit()
  }
  return { exportName, args, replies, terminal, bytes }
}

export {
  badJournal,
  decodeValue,
  encodeValue,
  encodeValues,
  ENGINE,
  FORMAT,
  frozen,
  journalLimit,
  limitReceipt,
  MAX_BYTES,
  readHistory,
  recordBytes,
  terminalReserve,
}
export type { Definition, JournalRecord, Manifest, Reply, Terminal, Wire }
