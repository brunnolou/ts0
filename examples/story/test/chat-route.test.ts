import { request } from "node:http"
import type { IncomingMessage, ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { Chat } from "@ai-sdk/react"
import {
  convertToModelMessages,
  DefaultChatTransport,
  simulateReadableStream,
} from "ai"
import { MockLanguageModelV4 } from "ai/test"
import { createServer as createViteServer, loadEnv } from "vite"
import type { PluginOption } from "vite"
import { expect, it, onTestFinished, vi } from "vitest"
import { storyChat } from "../server/chat"
import viteConfig from "../vite.config"

const { responses } = vi.hoisted(() => ({ responses: vi.fn() }))

vi.mock("@ai-sdk/openai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@ai-sdk/openai")>()),
  createOpenAI: () => ({ responses }),
}))

vi.mock("ai", async (importOriginal) => {
  const ai = await importOriginal<typeof import("ai")>()
  return { ...ai, convertToModelMessages: vi.fn(ai.convertToModelMessages) }
})

vi.mock("vite", async (importOriginal) => ({
  ...(await importOriginal<typeof import("vite")>()),
  loadEnv: vi.fn(),
}))

const requestBody = JSON.stringify({
  messages: [
    { id: "request", role: "user", parts: [{ type: "text", text: "Hello" }] },
  ],
})

function postRaw(url: string, host: string, body: string) {
  return new Promise<number | undefined>((resolve, reject) => {
    const client = request(
      url,
      {
        method: "POST",
        headers: { Host: host, "Content-Type": "application/json" },
      },
      (response) => {
        response.resume()
        resolve(response.statusCode)
      }
    )
    client.once("error", reject)
    client.write(body)
    client.end()
  })
}

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

async function serve(
  model: MockLanguageModelV4,
  host = "127.0.0.1",
  plugins: PluginOption[] = [storyChat("mock-key")]
) {
  responses.mockReturnValue(model)
  const vite = await createViteServer({
    configFile: false,
    envDir: false,
    server: { host, port: 0, watch: null, ws: false },
    plugins,
  })
  onTestFinished(() => vite.close())
  const route = vite.middlewares.stack.find(
    (layer) => layer.route === "/api/chat"
  )
  if (typeof route?.handle !== "function") {
    throw new Error("Chat route was not registered.")
  }
  const handle = route.handle as (
    request: IncomingMessage,
    response: ServerResponse
  ) => unknown
  const closed = deferred<void>()
  const settled = deferred<unknown>()
  const writes: { status: number; closed: boolean; headersSent: boolean }[] = []
  const server = vite.httpServer!
  server.removeAllListeners("request")
  server.on("request", (request: IncomingMessage, response: ServerResponse) => {
    const writeHead = response.writeHead.bind(response)
    vi.spyOn(response, "writeHead").mockImplementation((status, ...args) => {
      writes.push({
        status,
        closed: response.destroyed,
        headersSent: response.headersSent,
      })
      return writeHead(status, ...args)
    })
    response.once("close", closed.resolve)

    // Capture rejected middleware promises so this can check for errors that Connect would leave unhandled.
    void Promise.resolve(handle(request, response)).then(
      () => settled.resolve(undefined),
      (error) => {
        settled.resolve(error)
        response.destroy()
      }
    )
  })
  await vite.listen()
  const { port } = server.address() as AddressInfo
  const url = `http://127.0.0.1:${port}/api/chat`
  return {
    url,
    closed: closed.promise,
    settled: settled.promise,
    writes,
    async post(signal?: AbortSignal) {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: requestBody,
        signal,
      })
      return { status: response.status, text: await response.text() }
    },
  }
}

it("disables chat on a public listener even for a loopback client", async () => {
  const model = new MockLanguageModelV4()
  const route = await serve(model, "0.0.0.0")
  expect(await (await fetch(route.url)).json()).toEqual({ enabled: false })
  expect(await route.post()).toMatchObject({ status: 403 })
  expect(model.doStreamCalls).toHaveLength(0)
})

it("requires a loopback Host even when the listener is loopback-only", async () => {
  const model = new MockLanguageModelV4()
  const route = await serve(model)
  expect(await postRaw(route.url, "story.example.test", requestBody)).toBe(403)
  expect(model.doStreamCalls).toHaveLength(0)
})

it("keeps local chat disabled without a key", async () => {
  const model = new MockLanguageModelV4()
  const route = await serve(model, "127.0.0.1", [storyChat(undefined)])
  expect(await (await fetch(route.url)).json()).toEqual({ enabled: false })
  expect(await route.post()).toMatchObject({ status: 503 })
  expect(model.doStreamCalls).toHaveLength(0)
})

it("refuses declared and chunked bodies above the UTF-8 byte limit", async () => {
  const model = new MockLanguageModelV4()
  const route = await serve(model)
  const body = requestBody.replace("Hello", "é".repeat(512 * 1024))
  const response = await fetch(route.url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  })
  expect(response.status).toBe(400)
  expect(await response.text()).toBe("Invalid chat history.")
  expect(await postRaw(route.url, new URL(route.url).host, body)).toBe(400)
  expect(model.doStreamCalls).toHaveLength(0)
})

it("completes a normal reply without aborting the model on response close", async () => {
  const model = new MockLanguageModelV4({
    doStream: {
      stream: simulateReadableStream({
        chunks: [
          { type: "stream-start", warnings: [] },
          { type: "text-start", id: "reply" },
          { type: "text-delta", id: "reply", delta: "Hello back." },
          { type: "text-end", id: "reply" },
          {
            type: "finish",
            finishReason: { unified: "stop", raw: "stop" },
            usage,
          },
        ],
      }),
    },
  })
  const route = await serve(model)
  const reply = await route.post()
  await route.closed
  expect(reply.status).toBe(200)
  expect(reply.text).toContain("Hello back.")
  expect(reply.text).toContain("data: [DONE]")
  expect(await route.settled).toBeUndefined()
  const call = model.doStreamCalls[0]
  expect(call.abortSignal?.aborted).toBe(false)
  expect(call.tools?.map(({ name }) => name)).toContain("edit_story")
  expect(call.tools?.map(({ name }) => name)).not.toContain("run_view_script")
  expect(call.prompt[0]).toMatchObject({
    role: "system",
    content: expect.stringContaining(
      "Every saved edit_element, edit_story or write_story returns layout"
    ),
  })
})

it.each<{ env: Record<string, string>; script: boolean; preview: boolean }>([
  { env: {}, script: false, preview: true },
  { env: { VITE_STORY_VIEW_SCRIPT: "on" }, script: true, preview: true },
  { env: { VITE_STORY_PREVIEW: "off" }, script: false, preview: false },
])("configures dev chat from $env", async ({ env, script, preview }) => {
  vi.mocked(loadEnv).mockReturnValueOnce({ ...env, OPENAI_API_KEY: "mock-key" })
  const config = viteConfig({ command: "serve", mode: "development" })
  const model = new MockLanguageModelV4({
    doStream: {
      stream: simulateReadableStream({
        chunks: [
          {
            type: "finish",
            finishReason: { unified: "stop", raw: "stop" },
            usage,
          },
        ],
      }),
    },
  })
  const route = await serve(model, "127.0.0.1", config.plugins)
  expect(await route.post()).toMatchObject({ status: 200 })
  const call = model.doStreamCalls[0]
  const names = call.tools?.map(({ name }) => name)
  expect(names).toContain("edit_story")
  expect(names?.includes("run_view_script")).toBe(script)
  const system = call.prompt.find(({ role }) => role === "system")?.content
  expect(typeof system).toBe("string")
  expect(String(system).includes("Use run_view_script")).toBe(script)
  expect(String(system).includes("returns layout, the layout audit")).toBe(
    preview
  )
})

it("sends the model's tool input error to the UI instead of the request failure text", async () => {
  const model = new MockLanguageModelV4({
    doStream: [
      {
        stream: simulateReadableStream({
          chunks: [
            { type: "stream-start", warnings: [] },
            {
              type: "tool-call",
              toolCallId: "call-1",
              toolName: "edit_story",
              input: "{}",
            },
            {
              type: "finish",
              finishReason: { unified: "tool-calls", raw: "tool_calls" },
              usage,
            },
          ],
        }),
      },
      {
        stream: simulateReadableStream({
          chunks: [
            { type: "stream-start", warnings: [] },
            {
              type: "finish",
              finishReason: { unified: "stop", raw: "stop" },
              usage,
            },
          ],
        }),
      },
    ],
  })
  const route = await serve(model)
  const reply = await route.post()
  await route.closed
  const events = reply.text
    .split("\n")
    .filter((line) => line.startsWith("data: {"))
    .map((line) => JSON.parse(line.slice(6)) as Record<string, unknown>)
  const inputError = events.find((event) => event.type === "tool-input-error")
  expect(inputError?.errorText).toMatch(/Invalid input for tool edit_story/)
  expect(reply.text).not.toContain("The model request failed")
})

it("answers a turn after an errored tool call with an invalid input", async () => {
  const model = new MockLanguageModelV4({
    doStream: {
      stream: simulateReadableStream({
        chunks: [
          { type: "stream-start", warnings: [] },
          { type: "text-start", id: "reply" },
          { type: "text-delta", id: "reply", delta: "Retrying." },
          { type: "text-end", id: "reply" },
          {
            type: "finish",
            finishReason: { unified: "stop", raw: "stop" },
            usage,
          },
        ],
      }),
    },
  })
  const route = await serve(model)
  const response = await fetch(route.url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messages: [
        { id: "ask", role: "user", parts: [{ type: "text", text: "Edit." }] },
        {
          id: "reply",
          role: "assistant",
          parts: [
            {
              type: "tool-edit_story",
              toolCallId: "edit",
              state: "output-error",
              input: { old_string: "a", new_string: "b" },
              errorText: "Invalid input for tool edit_story.",
            },
          ],
        },
        {
          id: "again",
          role: "user",
          parts: [{ type: "text", text: "Retry." }],
        },
      ],
    }),
  })
  expect(response.status).toBe(200)
  expect(await response.text()).toContain("Retrying.")
  expect(model.doStreamCalls).toHaveLength(1)
  expect(JSON.stringify(model.doStreamCalls[0].prompt)).toContain(
    "Invalid input for tool edit_story."
  )
})

it("aborts a pending model startup when the client disconnects", async () => {
  const started = deferred<AbortSignal>()
  const providerAborted = deferred<void>()
  const model = new MockLanguageModelV4({
    doStream({ abortSignal }) {
      if (!abortSignal) {
        throw new Error("Model startup needs an abort signal.")
      }
      return new Promise((_, reject) => {
        abortSignal.addEventListener(
          "abort",
          () => {
            providerAborted.resolve()
            reject(abortSignal.reason)
          },
          { once: true }
        )
        started.resolve(abortSignal)
      })
    },
  })
  const route = await serve(model)
  const disconnect = new AbortController()
  const request = route.post(disconnect.signal).catch((error: unknown) => error)
  const signal = await started.promise
  disconnect.abort()
  expect(await request).toMatchObject({ name: "AbortError" })
  await providerAborted.promise
  await route.closed
  expect(signal.aborted).toBe(true)
  expect(await route.settled).toBeUndefined()
  expect(route.writes).toEqual([
    { status: 200, closed: false, headersSent: false },
  ])
})

it("handles Stop after a streamed token without writing another response", async () => {
  const model = new MockLanguageModelV4({
    async doStream({ abortSignal }) {
      return {
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: "stream-start", warnings: [] })
            controller.enqueue({ type: "text-start", id: "reply" })
            controller.enqueue({
              type: "text-delta",
              id: "reply",
              delta: "Partial reply.",
            })
            abortSignal?.addEventListener(
              "abort",
              () => controller.error(abortSignal.reason),
              { once: true }
            )
          },
        }),
      }
    },
  })
  const route = await serve(model)
  const chat = new Chat({
    transport: new DefaultChatTransport({ api: route.url }),
  })
  const request = chat.sendMessage({ text: "Hello" })
  await vi.waitFor(() => {
    expect(chat.status).toBe("streaming")
    expect(chat.messages.at(-1)?.parts).toContainEqual(
      expect.objectContaining({ type: "text", text: "Partial reply." })
    )
  })
  await chat.stop()
  await request
  await route.closed
  expect(chat.status).toBe("ready")
  expect(model.doStreamCalls[0].abortSignal?.aborted).toBe(true)
  expect(await route.settled).toBeUndefined()
  expect(route.writes).toEqual([
    { status: 200, closed: false, headersSent: false },
  ])
})

it("skips the 500 response if startup rejects after the socket has closed", async () => {
  const started = deferred<void>()
  const conversion =
    deferred<Awaited<ReturnType<typeof convertToModelMessages>>>()
  vi.mocked(convertToModelMessages).mockImplementationOnce(() => {
    started.resolve()
    return conversion.promise
  })
  const model = new MockLanguageModelV4()
  const route = await serve(model)
  const disconnect = new AbortController()
  const request = route.post(disconnect.signal).catch((error: unknown) => error)
  await started.promise
  disconnect.abort()
  expect(await request).toMatchObject({ name: "AbortError" })
  await route.closed
  conversion.reject(new DOMException("Client disconnected", "AbortError"))

  expect(await route.settled).toBeUndefined()
  expect(model.doStreamCalls).toHaveLength(0)
  expect(route.writes).toEqual([])
})
