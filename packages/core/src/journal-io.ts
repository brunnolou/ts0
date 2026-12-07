import { applyHost, taskSignal } from "./boundary.js"
import { DurableError, type TaskSignal } from "./task-types.js"

/** Pass only boundary-owned operations to the activation driver. */
function taskIO<Write>(
  append: (write: Write) => Promise<boolean>,
  signal: TaskSignal | undefined
) {
  if (typeof append !== "function") {
    throw new DurableError(
      "TASK_INPUT",
      "Provide an asynchronous journal append."
    )
  }
  return {
    append: (write: Write) => applyHost(append, [write]),
    signal: taskSignal(signal),
  }
}

function utf8Size(text: string): number {
  let bytes = 0
  for (const char of text) {
    const code = char.codePointAt(0)!
    bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4
  }
  return bytes
}

type JournalData =
  | null
  | boolean
  | number
  | string
  | readonly JournalData[]
  | { readonly [key: string]: JournalData }

/** Bound the JSON text before parsing it without a reviver. The codec checks the wire shape. */
function readJournal(text: string, maxBytes: number): JournalData {
  if (typeof text !== "string") {
    throw new DurableError(
      "JOURNAL_INVALID",
      "Provide the authoritative journal as JSON text."
    )
  }
  if (text.length > maxBytes || utf8Size(text) > maxBytes) {
    throw new DurableError("JOURNAL_LIMIT", "Journal exceeds its byte limit.")
  }
  try {
    return JSON.parse(text) as JournalData
  } catch {
    throw new DurableError("JOURNAL_INVALID", "Journal is not valid JSON.")
  }
}

export { readJournal, taskIO, utf8Size }
export type { JournalData }
