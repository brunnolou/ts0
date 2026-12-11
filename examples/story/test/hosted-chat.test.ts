import { get, put, BlobPreconditionFailedError } from "@vercel/blob"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { reserveChatRequest } from "../server/chat-quota"
import { hostedChat } from "../server/hosted-chat"

vi.mock("@vercel/blob", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vercel/blob")>()),
  get: vi.fn(),
  put: vi.fn(),
}))

const now = new Date("2026-12-05T12:00:00Z")
const day = 20792
const url = "https://ts0.dev/api/chat"

function stored(used: number, storedDay = day) {
  const blob = {
    pathname: "story-chat-quota.json",
    url: "https://quota.private.blob.vercel-storage.com/story-chat-quota.json",
    downloadUrl:
      "https://quota.private.blob.vercel-storage.com/story-chat-quota.json?download=1",
    contentType: "application/json",
    contentDisposition: "inline",
    cacheControl: "private",
    size: 20,
    uploadedAt: now,
    etag: '"old-etag"',
  }
  return {
    statusCode: 200 as const,
    stream: new Response(JSON.stringify({ day: storedDay, used })).body!,
    headers: new Headers(),
    blob,
  }
}

function chatRequest(body: unknown, origin = "https://ts0.dev") {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify(body),
  })
}

const message = {
  id: "1",
  role: "user",
  parts: [{ type: "text", text: "Hello" }],
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(now)
  vi.stubEnv("OPENAI_API_KEY", "test-key")
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "test-token")
  vi.stubEnv("BLOB_STORE_ID", undefined)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

it("rechecks the quota after a concurrent request reserves the last call", async () => {
  vi.mocked(get)
    .mockResolvedValueOnce(stored(299))
    .mockResolvedValueOnce(stored(300))
  vi.mocked(put).mockRejectedValueOnce(new BlobPreconditionFailedError())
  const response = await hostedChat(chatRequest({ messages: [message] }))
  expect(response.status).toBe(429)
  expect(response.headers.get("Retry-After")).toBe("43200")
  expect(response.headers.get("X-Story-Chat-Limit")).toBe("daily")
  expect(put).toHaveBeenCalledExactlyOnceWith(
    "story-chat-quota.json",
    JSON.stringify({ day, used: 300 }),
    expect.objectContaining({ access: "private", ifMatch: '"old-etag"' })
  )
})

it("starts a new quota when the UTC day changes", async () => {
  vi.mocked(get).mockResolvedValueOnce(stored(300, day - 1))
  expect(await reserveChatRequest(new AbortController().signal)).toEqual({
    retryAfter: 0,
  })
  expect(put).toHaveBeenCalledExactlyOnceWith(
    "story-chat-quota.json",
    JSON.stringify({ day, used: 1 }),
    expect.objectContaining({ allowOverwrite: true })
  )
})

it("rejects traffic before the model when quota storage fails", async () => {
  vi.mocked(get).mockRejectedValueOnce(new Error("storage is down"))
  expect((await hostedChat(chatRequest({ messages: [message] }))).status).toBe(
    503
  )
  expect(put).not.toHaveBeenCalled()
})

it("rejects remote image URLs before reserving quota", async () => {
  const response = await hostedChat(
    chatRequest({
      messages: [
        {
          ...message,
          parts: [
            {
              type: "file",
              mediaType: "image/jpeg",
              url: "https://example.com/image.jpg",
            },
          ],
        },
      ],
    })
  )
  expect(response.status).toBe(400)
  expect(get).not.toHaveBeenCalled()
})

it("rejects a JSON request without Origin before reserving quota", async () => {
  const request = chatRequest({ messages: [message] })
  request.headers.delete("Origin")
  expect((await hostedChat(request)).status).toBe(403)
  expect(get).not.toHaveBeenCalled()
  expect(put).not.toHaveBeenCalled()
})

it("requires the model key and quota store and only admits same-origin JSON", async () => {
  expect(await (await hostedChat(new Request(url))).json()).toEqual({
    enabled: true,
  })
  expect(
    (
      await hostedChat(
        chatRequest({ messages: [message] }, "https://example.com")
      )
    ).status
  ).toBe(403)
  expect(
    (
      await hostedChat(
        chatRequest({
          messages: [
            {
              ...message,
              parts: [{ type: "text", text: "a".repeat(256 * 1024) }],
            },
          ],
        })
      )
    ).status
  ).toBe(400)
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", undefined)
  expect(await (await hostedChat(new Request(url))).json()).toEqual({
    enabled: false,
  })
  expect((await hostedChat(chatRequest({ messages: [message] }))).status).toBe(
    503
  )
  expect(get).not.toHaveBeenCalled()
})
