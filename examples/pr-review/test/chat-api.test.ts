import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { Chat } from "@ai-sdk/react"
import { DefaultChatTransport, simulateReadableStream } from "ai"
import { MockLanguageModelV4 } from "ai/test"
import type { NextApiRequest, NextApiResponse } from "next"
import { afterEach, expect, it, vi } from "vitest"
import handler from "../src/pages/api/chat"

const { openai } = vi.hoisted(() => ({ openai: vi.fn() }))
vi.mock("@ai-sdk/openai", () => ({ openai }))

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
}

it("replays tool validation errors unchanged and keeps request errors generic", async () => {
  vi.stubEnv("OPENAI_API_KEY", "test-key")
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
  const error = vi.spyOn(console, "error").mockImplementation(() => {})
  const model = new MockLanguageModelV4({
    doStream: [
      {
        stream: simulateReadableStream({
          chunks: [
            { type: "stream-start", warnings: [] },
            {
              type: "tool-call",
              toolCallId: "invalid-edit",
              toolName: "write_view",
              input: JSON.stringify({ source: 42 }),
            },
            {
              type: "finish",
              finishReason: { unified: "tool-calls", raw: "tool-calls" },
              usage,
            },
          ],
        }),
      },
      {
        stream: simulateReadableStream({
          chunks: [
            { type: "stream-start", warnings: [] },
            { type: "error", error: new Error("private provider detail") },
          ],
        }),
      },
    ],
  })
  openai.mockReturnValue(model)
  const server = createServer(async (request, response) => {
    try {
      let body = ""
      for await (const chunk of request) {
        body += chunk
      }
      Object.assign(request, { body: JSON.parse(body) })
      await handler(request as NextApiRequest, response as NextApiResponse)
    } catch (cause) {
      response.destroy(cause as Error)
    }
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  try {
    const { port } = server.address() as AddressInfo
    const onError = vi.fn()
    const chat = new Chat({
      transport: new DefaultChatTransport({
        api: `http://127.0.0.1:${port}/api/chat`,
      }),
      onError,
    })
    await chat.sendMessage({ text: "Update the view." })
    const part = chat.messages
      .at(-1)
      ?.parts.find((part) => part.type === "tool-write_view")
    expect(part).toMatchObject({
      state: "output-error",
      errorText: expect.stringContaining("Invalid input"),
    })
    await chat.sendMessage({ text: "Try again." })
    const results = model.doStreamCalls.flatMap((call) =>
      call.prompt.flatMap((message) =>
        message.role === "tool" ? message.content : []
      )
    )
    const replayed = results.filter(
      (result) =>
        result.type === "tool-result" && result.toolCallId === "invalid-edit"
    )
    expect(replayed.length).toBeGreaterThanOrEqual(2)
    expect(replayed.at(-1)).toEqual(replayed[0])
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({
        message:
          "The model request failed. Check OPENAI_API_KEY and OPENAI_MODEL.",
      })
    )
    expect(warn).toHaveBeenCalledWith("PR review model request failed.")
    expect(error).not.toHaveBeenCalled()
    expect(JSON.stringify(warn.mock.calls)).not.toContain(
      "private provider detail"
    )
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    )
  }
})
