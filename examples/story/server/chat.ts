import { isIP } from "node:net"
import type { IncomingMessage } from "node:http"
import { createOpenAI } from "@ai-sdk/openai"
import type { Plugin } from "vite"
import { validateConversation } from "../src/tool-definitions.ts"
import {
  defaultModel,
  storyAuthor,
  storyPrompt,
  streamStory,
} from "./story-model.ts"
import type { StoryTools } from "./story-model.ts"

const bodyLimit = 1024 * 1024
const hostHeader = /^(localhost|127\.[\d.]+|\[::1\])(?::\d+)?$/i

function isLoopbackAddress(address: string | undefined): boolean {
  return (
    address === "::1" ||
    (address !== undefined && address.startsWith("127.") && isIP(address) === 4)
  )
}

async function readMessages(request: IncomingMessage) {
  if (Number(request.headers["content-length"]) > bodyLimit) {
    request.resume()
    return null
  }
  const parts: Buffer[] = []
  let bytes = 0
  const chunks: AsyncIterable<Buffer> = request.iterator({
    destroyOnReturn: false,
  })
  for await (const chunk of chunks) {
    bytes += chunk.length
    if (bytes > bodyLimit) {
      request.resume()
      return null
    }
    parts.push(chunk)
  }
  return validateConversation(
    JSON.parse(Buffer.concat(parts).toString("utf8")).messages
  )
}

function storyChat(
  apiKey: string | undefined,
  modelName = defaultModel,
  tools: StoryTools = { script: false, preview: true }
): Plugin {
  return {
    name: "story-chat",
    configureServer(server) {
      const model = apiKey
        ? createOpenAI({ apiKey }).responses(modelName)
        : null
      const author = storyAuthor(tools)
      server.middlewares.use("/api/chat", async (request, response) => {
        response.setHeader("Cache-Control", "no-store")
        const listener = server.httpServer?.address()
        const host = request.headers.host ?? ""
        const hostname = hostHeader.exec(host)?.[1]?.toLowerCase()
        const local =
          listener != null &&
          typeof listener !== "string" &&
          isLoopbackAddress(listener.address) &&
          isLoopbackAddress(request.socket.remoteAddress) &&
          (hostname === "localhost" ||
            hostname === "[::1]" ||
            isLoopbackAddress(hostname))
        if (request.method === "GET") {
          response.setHeader("Content-Type", "application/json")
          response.end(JSON.stringify({ enabled: local && model !== null }))
          return
        }
        if (request.method !== "POST") {
          response.writeHead(405, { Allow: "GET, POST" }).end()
          return
        }
        if (!local) {
          response.writeHead(403).end("Story chat requires loopback Vite.")
          return
        }
        if (!model) {
          response
            .writeHead(503)
            .end(
              "Add OPENAI_API_KEY to examples/story/.env.local, then restart Vite."
            )
          return
        }
        if (
          !request.headers["content-type"]?.startsWith("application/json") ||
          (request.headers.origin &&
            URL.parse(request.headers.origin)?.host !== host)
        ) {
          response.writeHead(403).end("Expected a same-origin JSON request.")
          return
        }
        const messages = await readMessages(request).catch(() => null)
        if (response.destroyed) {
          return
        }
        if (!messages?.length) {
          response.writeHead(400).end("Invalid chat history.")
          return
        }
        const abort = new AbortController()
        response.once("close", () => {
          if (!response.writableFinished) {
            abort.abort()
          }
        })
        try {
          const stream = await streamStory(
            model,
            messages,
            author,
            abort.signal
          )
          if (response.destroyed) {
            return
          }
          await stream.pipeUIMessageStreamToResponse(response, {
            originalMessages: messages,
            sendReasoning: true,
            sendSources: true,
            // Keep tool input errors as the model saw them, so the next
            // request replays the same history.
            redactToolErrors: false,
            onError: (error) => {
              console.error(error)
              return "The model request failed. Check the API key and model in .env.local."
            },
          })
        } catch {
          if (!response.destroyed && !response.headersSent) {
            response.writeHead(500).end("Unable to start the chat response.")
          }
        }
      })
    },
  }
}

export { defaultModel, storyAuthor, storyChat, storyPrompt, streamStory }
