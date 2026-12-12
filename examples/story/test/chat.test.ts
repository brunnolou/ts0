import { Chat } from "@ai-sdk/react"
import {
  DefaultChatTransport,
  lastAssistantMessageIsCompleteWithToolCalls,
  simulateReadableStream,
} from "ai"
import { MockLanguageModelV4 } from "ai/test"
import { expect, it, vi } from "vitest"
import { defaultModel, storyAuthor, streamStory } from "../server/chat"
import { createStory, seedSource } from "../src/story"
import { createStoryPreview, streamedWrite } from "../src/story-preview"
import { executeTool } from "../src/story-tools"

const author = { ...storyAuthor(), instructions: "Edit this story." }
const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
}

it("streams a model tool call, edits the browser story, and sends the result back", async () => {
  const story = await createStory()
  const model = new MockLanguageModelV4({
    modelId: defaultModel,
    doStream: [
      {
        stream: simulateReadableStream({
          chunks: [
            { type: "stream-start", warnings: [] },
            {
              type: "tool-call",
              toolCallId: "edit-1",
              toolName: "edit_story",
              input: JSON.stringify({
                edits: [
                  {
                    old_string: "When the city can’t cool down",
                    new_string: "After the sun goes down",
                  },
                ],
              }),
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
            { type: "text-start", id: "reply" },
            {
              type: "text-delta",
              id: "reply",
              delta: "I updated the headline.",
            },
            { type: "text-end", id: "reply" },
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
  const fetch = vi.fn<typeof globalThis.fetch>(async (_, init) => {
    const { messages } = JSON.parse(String(init?.body))
    const result = await streamStory(model, messages, author)
    return result.toUIMessageStreamResponse({ originalMessages: messages })
  })
  const chat = new Chat({
    transport: new DefaultChatTransport({ fetch }),
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
    async onToolCall({ toolCall }) {
      void chat.addToolOutput({
        tool: toolCall.toolName,
        toolCallId: toolCall.toolCallId,
        output: await executeTool(story, toolCall.toolName, toolCall.input),
      })
    },
  })
  await chat.sendMessage({ text: "Write a new headline." })
  await vi.waitFor(() =>
    expect(chat.messages.at(-1)?.parts).toContainEqual(
      expect.objectContaining({ type: "text", text: "I updated the headline." })
    )
  )
  expect(story.read().source).toContain("After the sun goes down")
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(model.doStreamCalls[0].providerOptions).toMatchObject({
    openai: { reasoningEffort: "low" },
  })
  expect(model.doStreamCalls[1].prompt).toContainEqual({
    role: "tool",
    content: [
      expect.objectContaining({
        toolCallId: "edit-1",
        output: {
          type: "json",
          value: {
            ok: true,
            message: "Accepted. Interaction state was reset.",
          },
        },
      }),
    ],
  })
})

it("streams write_story input to the browser and previews it before the write", async () => {
  const story = await createStory()
  const accepted = story.read()
  const source = seedSource.replace(
    "When the city can’t cool down",
    "A report after dusk"
  )
  const json = JSON.stringify({ source })
  const deltas = json.match(/[^]{1,512}/g)!
  const model = new MockLanguageModelV4({
    modelId: defaultModel,
    doStream: {
      stream: simulateReadableStream({
        chunks: [
          { type: "stream-start", warnings: [] },
          { type: "tool-input-start", id: "write-1", toolName: "write_story" },
          ...deltas.map((delta) => ({
            type: "tool-input-delta" as const,
            id: "write-1",
            delta,
          })),
          { type: "tool-input-end", id: "write-1" },
          {
            type: "tool-call",
            toolCallId: "write-1",
            toolName: "write_story",
            input: json,
          },
          {
            type: "finish",
            finishReason: { unified: "tool-calls", raw: "tool-calls" },
            usage,
          },
        ],
      }),
    },
  })
  const chat = new Chat({
    transport: new DefaultChatTransport({
      fetch: async (_, init) => {
        const { messages } = JSON.parse(String(init?.body))
        const result = await streamStory(model, messages, author)
        return result.toUIMessageStreamResponse({ originalMessages: messages })
      },
    }),
  })
  const preview = createStoryPreview(story)
  const seen: string[] = []
  chat["~registerMessagesCallback"](() => {
    const write = streamedWrite(chat.messages.at(-1), true)
    if (write) {
      seen.push(write.source)
      preview.show(write.id, write.source, write.complete)
    }
  })
  await chat.sendMessage({ text: "Retitle the story." })
  await vi.waitFor(() => expect(preview.read()?.streaming).toBe(false))

  expect(seen.length).toBeGreaterThan(deltas.length / 2)
  expect(seen.some((partial) => partial.length < source.length / 2)).toBe(true)
  expect(
    seen.every((partial, index) => partial.startsWith(seen[index - 1] ?? ""))
  ).toBe(true)
  expect(seen.at(-1)).toBe(source)
  expect(JSON.stringify(preview.read()?.frame?.tree)).toContain(
    "A report after dusk"
  )
  expect(story.read()).toBe(accepted)
})
