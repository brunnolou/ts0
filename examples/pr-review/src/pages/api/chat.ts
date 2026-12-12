import { openai } from "@ai-sdk/openai"
import {
  convertToModelMessages,
  isStepCount,
  safeValidateUIMessages,
  streamText,
} from "ai"
import type { NextApiRequest, NextApiResponse } from "next"
import { buildSystemPrompt, createPrViewTools } from "@/runtime/prompt"

/*
 * A Pages Router route, not an App Router route handler: route handlers run
 * in the React Server layer, and the prompt reads the catalog, which imports
 * the React components it describes.
 */

const MAX_STEPS = 10

// Schema-only tools: the browser runs them against its live view and sends
// each result back with `addToolOutput`.
const { tools } = createPrViewTools()
const instructions = buildSystemPrompt()

function isConfigured(): boolean {
  const key = process.env.OPENAI_API_KEY
  return typeof key === "string" && key.trim() !== ""
}

async function handler(request: NextApiRequest, response: NextApiResponse) {
  response.setHeader("Cache-Control", "no-store")
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST")
    response.status(405).json({ error: "Use POST." })
    return
  }
  if (!isConfigured()) {
    response.status(503).json({
      error:
        "OPENAI_API_KEY is not configured. Presets and offline summaries still work locally.",
    })
    return
  }
  const body: unknown = request.body
  const raw =
    typeof body === "object" && body !== null && "messages" in body
      ? body.messages
      : undefined
  const validated = await safeValidateUIMessages({ messages: raw, tools })
  if (!validated.success) {
    response.status(400).json({ error: "Invalid chat history." })
    return
  }

  const abort = new AbortController()
  response.once("close", () => {
    if (!response.writableFinished) {
      abort.abort()
    }
  })
  const result = streamText({
    model: openai(process.env.OPENAI_MODEL || "gpt-6-luna"),
    providerOptions: { openai: { reasoningEffort: "medium" } },
    instructions,
    messages: await convertToModelMessages(validated.data, { tools }),
    tools,
    stopWhen: isStepCount(MAX_STEPS),
    abortSignal: abort.signal,
    onError: () => {
      console.warn("PR review model request failed.")
    },
  })
  await result.pipeUIMessageStreamToResponse(response, {
    redactToolErrors: false,
    onError: () =>
      "The model request failed. Check OPENAI_API_KEY and OPENAI_MODEL.",
  })
}

export { handler as default }
