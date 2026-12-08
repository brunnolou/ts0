import type { UIMessage } from "ai"

const hostedChatBodyBytes = 256 * 1024
const encoder = new TextEncoder()

type ReadScope = {
  readonly fullAll: boolean
  readonly fullFile: boolean
  readonly module?: string
  readonly declaration?: string
  readonly startLine?: number
  readonly endLine?: number
}

function readScope(part: UIMessage["parts"][number]): ReadScope | undefined {
  if (part.type !== "tool-read_story" || part.state !== "output-available") {
    return undefined
  }
  const output =
    "output" in part && part.output && typeof part.output === "object"
      ? (part.output as Record<string, unknown>)
      : undefined
  if (!output || typeof output.content !== "string" || "error" in output) {
    return undefined
  }
  const input =
    "input" in part && part.input && typeof part.input === "object"
      ? (part.input as Record<string, unknown>)
      : {}
  const module = typeof input.module === "string" ? input.module : undefined
  const declaration =
    typeof input.declaration === "string" ? input.declaration : undefined
  const offset = typeof input.offset === "number" ? input.offset : undefined
  const limit = typeof input.limit === "number" ? input.limit : undefined
  const fullFile =
    declaration === undefined && offset === undefined && limit === undefined
  const startLine =
    typeof output.startLine === "number" ? output.startLine : undefined
  const endLine =
    typeof output.endLine === "number" ? output.endLine : undefined
  return {
    fullAll: input.full === true && module === undefined,
    fullFile,
    module,
    declaration,
    startLine,
    endLine,
  }
}

function coversRead(later: ReadScope, earlier: ReadScope) {
  if (later.fullAll) {
    return true
  }
  if (earlier.fullAll || later.module !== earlier.module) {
    return false
  }
  if (later.fullFile) {
    return true
  }
  if (earlier.fullFile) {
    return false
  }
  if (
    later.declaration !== undefined &&
    later.declaration === earlier.declaration
  ) {
    return true
  }
  return (
    later.startLine !== undefined &&
    later.endLine !== undefined &&
    earlier.startLine !== undefined &&
    earlier.endLine !== undefined &&
    later.startLine <= earlier.startLine &&
    later.endLine >= earlier.endLine
  )
}

function chatRequest(messages: UIMessage[], maxBytes: number) {
  let bytes = '{"messages":[]}'.length
  let start = messages.length
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index]
    bytes += encoder.encode(JSON.stringify(message)).length
    if (index < messages.length - 1) {
      bytes++
    }
    if (bytes > maxBytes) {
      break
    }
    if (message.role === "user") {
      start = index
    }
  }
  if (start < messages.length) {
    return { messages: messages.slice(start) }
  }
  const lastUser = messages.findLastIndex(({ role }) => role === "user")
  const turn = messages.slice(Math.max(0, lastUser)).map((message) => ({
    ...message,
    parts: message.parts.filter(({ type }) => type !== "file"),
  }))
  const withoutImage = { messages: turn }
  if (encoder.encode(JSON.stringify(withoutImage)).length <= maxBytes) {
    return withoutImage
  }
  // Compact only reads covered by a newer read; keep distinct slices and diagnostics.
  const reads = turn
    .flatMap(({ parts }) => parts)
    .flatMap((part) => {
      const scope = readScope(part)
      return scope ? [{ part, scope }] : []
    })
  const superseded = new Set(
    reads
      .filter(({ scope }, index) =>
        reads.slice(index + 1).some((later) => coversRead(later.scope, scope))
      )
      .map(({ part }) => part)
  )
  const compact = {
    messages: turn.map((message) => ({
      ...message,
      parts: message.parts.map((part) =>
        superseded.has(part)
          ? {
              ...part,
              output: { message: "Superseded by a newer read_story result." },
            }
          : part
      ),
    })),
  }
  if (encoder.encode(JSON.stringify(compact)).length <= maxBytes) {
    return compact
  }
  const omittedSource = "[Rejected source omitted]"
  const compactRejected = {
    messages: compact.messages.map((message) => ({
      ...message,
      parts: message.parts.map((part) => {
        if (
          part.type !== "tool-write_story" ||
          part.state !== "output-available" ||
          !part.output ||
          typeof part.output !== "object" ||
          !("error" in part.output) ||
          !part.input ||
          typeof part.input !== "object" ||
          !("source" in part.input) ||
          typeof part.input.source !== "string" ||
          part.input.source.length <= omittedSource.length
        ) {
          return part
        }
        return { ...part, input: { ...part.input, source: omittedSource } }
      }),
    })),
  }
  if (encoder.encode(JSON.stringify(compactRejected)).length <= maxBytes) {
    return compactRejected
  }
  throw new Error(
    "This turn is too large to send. Try a shorter request or edit the report in Source."
  )
}

export { chatRequest, hostedChatBodyBytes }
