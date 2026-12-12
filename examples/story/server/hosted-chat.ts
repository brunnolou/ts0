import { createOpenAI } from "@ai-sdk/openai"
import { hostedChatBodyBytes } from "../src/chat-request.ts"
import { validateConversation } from "../src/tool-definitions.ts"
import { hasChatQuotaStorage, reserveChatRequest } from "./chat-quota.ts"
import { defaultModel, storyAuthor, streamStory } from "./story-model.ts"

const responseHeaders = { "Cache-Control": "no-store" }

async function readMessages(request: Request) {
  if (
    !request.body ||
    Number(request.headers.get("content-length")) > hostedChatBodyBytes
  ) {
    return null
  }
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let bytes = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) {
        break
      }
      bytes += value.byteLength
      if (bytes > hostedChatBodyBytes) {
        void reader.cancel().catch(() => {})
        return null
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"))
  return validateConversation(parsed.messages)
}

async function hostedChat(request: Request) {
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  const enabled = Boolean(apiKey && hasChatQuotaStorage())
  if (request.method === "GET") {
    return Response.json({ enabled }, { headers: responseHeaders })
  }
  if (request.method !== "POST") {
    return new Response(null, {
      status: 405,
      headers: { ...responseHeaders, Allow: "GET, POST" },
    })
  }
  if (!enabled) {
    return new Response("Chat is unavailable right now.", {
      status: 503,
      headers: responseHeaders,
    })
  }
  const origin = request.headers.get("origin")
  if (
    request.headers.get("content-type")?.split(";", 1)[0].toLowerCase() !==
      "application/json" ||
    origin !== new URL(request.url).origin
  ) {
    return new Response("Expected a same-origin JSON request.", {
      status: 403,
      headers: responseHeaders,
    })
  }
  const messages = await readMessages(request).catch(() => null)
  if (!messages?.length) {
    return new Response(
      "Invalid chat history or the conversation is too long.",
      { status: 400, headers: responseHeaders }
    )
  }

  try {
    const { retryAfter } = await reserveChatRequest(request.signal)
    if (retryAfter) {
      return new Response(null, {
        status: 429,
        headers: {
          ...responseHeaders,
          "Retry-After": String(retryAfter),
          "X-Story-Chat-Limit": "daily",
        },
      })
    }
    const model = createOpenAI({ apiKey }).responses(defaultModel)
    const result = await streamStory(
      model,
      messages,
      storyAuthor({ script: true, preview: true }),
      request.signal,
      {
        maxOutputTokens: 8192,
        maxRetries: 0,
      }
    )
    return result.toUIMessageStreamResponse({
      headers: responseHeaders,
      originalMessages: messages,
      sendSources: true,
      // Keep tool input errors as the model saw them, so the next request
      // replays the same history.
      redactToolErrors: false,
      onError: (error) => {
        console.error(error)
        return "The assistant couldn't reply. Try again in a moment."
      },
    })
  } catch {
    return new Response(
      "The assistant is unavailable right now. Try again in a moment.",
      {
        status: 503,
        headers: responseHeaders,
      }
    )
  }
}

export { hostedChat }
