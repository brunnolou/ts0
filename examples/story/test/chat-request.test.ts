import type { UIMessage } from "ai"
import { expect, it } from "vitest"
import { chatRequest, hostedChatBodyBytes } from "../src/chat-request"
import { validateConversation } from "../src/tool-definitions"

const image = {
  type: "file" as const,
  mediaType: "image/jpeg",
  filename: "image.jpeg",
  url: "data:image/jpeg;base64,/9j/AAAA",
}

it("keeps image bytes and discards provider file references", async () => {
  const message = {
    id: "image",
    role: "user",
    parts: [{ ...image, providerReference: { openai: "file-example" } }],
  }
  const validated = await validateConversation([message])
  expect(validated?.[0]?.parts).toEqual([image])
  expect(
    await validateConversation([message, { ...message, id: "second" }])
  ).toBeNull()
})

it("trims whole conversation turns when an attachment grows the request", () => {
  const older: UIMessage = {
    id: "old",
    role: "user",
    parts: [{ type: "text", text: "é".repeat(90_000) }],
  }
  const reply: UIMessage = {
    id: "reply",
    role: "assistant",
    parts: [{ type: "text", text: "Prior answer" }],
  }
  const latest: UIMessage = {
    id: "latest",
    role: "user",
    parts: [{ ...image, url: image.url + "AAAA".repeat(32_000) }],
  }
  expect(chatRequest([older, reply, latest], hostedChatBodyBytes)).toEqual({
    messages: [latest],
  })
})

it("keeps the newest source and the stale diagnostic within the hosted limit", () => {
  const read = (toolCallId: string, source: string) => ({
    type: "tool-read_story" as const,
    state: "output-available" as const,
    toolCallId,
    input: {},
    output: { source },
  })
  const older = read("older", "à".repeat(45_000))
  const current = read("current", "é".repeat(45_000))
  const rejected = {
    type: "tool-write_story" as const,
    toolCallId: "stale",
    state: "output-available" as const,
    input: { source: "ç".repeat(45_000) },
    output: { ok: false, error: { code: "STALE_SOURCE" } },
  }
  const user: UIMessage = {
    id: "user",
    role: "user",
    parts: [{ type: "text", text: "Rewrite the report." }],
  }
  const assistant: UIMessage = {
    id: "assistant",
    role: "assistant",
    parts: [older, rejected, current],
  }
  const request = chatRequest([user, assistant], hostedChatBodyBytes)
  expect(request.messages).toEqual([
    user,
    {
      ...assistant,
      parts: [
        {
          ...older,
          output: { message: "Superseded by a newer read_story result." },
        },
        rejected,
        current,
      ],
    },
  ])
  expect(Buffer.byteLength(JSON.stringify(request))).toBeLessThan(
    hostedChatBodyBytes
  )
  expect(assistant.parts[0]).toBe(older)
})
