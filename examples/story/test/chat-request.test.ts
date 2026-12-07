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
