import type { UIMessage } from "ai"

const hostedChatBodyBytes = 256 * 1024
const encoder = new TextEncoder()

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
  throw new Error(
    "This turn is too large to send. Try a shorter request or edit the report in Source."
  )
}

export { chatRequest, hostedChatBodyBytes }
