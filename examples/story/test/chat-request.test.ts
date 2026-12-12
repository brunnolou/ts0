import type { UIMessage } from "ai"
import { expect, it } from "vitest"
import {
  chatRequest,
  hostedChatBodyBytes,
  latestCaptures,
} from "../src/chat-request"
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
    input: { full: true },
    output: { content: source },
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

it("preserves distinct source slices and full reads during compaction", () => {
  const read = (
    toolCallId: string,
    input: Record<string, unknown>,
    output: Record<string, unknown>
  ) => ({
    type: "tool-read_story" as const,
    state: "output-available" as const,
    toolCallId,
    input,
    output,
  })
  const full = read(
    "full",
    { full: true },
    { content: "à".repeat(35_000), startLine: 1, endLine: 100 }
  )
  const modOld = read(
    "mod-old",
    { module: "lib:figure", offset: 1, limit: 10 },
    { content: "é".repeat(45_000), startLine: 1, endLine: 10 }
  )
  const modFull = read(
    "mod-full",
    { module: "lib:figure" },
    { content: "ç".repeat(35_000), startLine: 1, endLine: 20 }
  )
  const slice = read(
    "slice",
    { offset: 1, limit: 100 },
    { content: "õ".repeat(35_000), startLine: 1, endLine: 100 }
  )
  const outline = read(
    "outline",
    {},
    { outline: true, declarations: ["View:1-100"] }
  )
  const user: UIMessage = {
    id: "user",
    role: "user",
    parts: [{ type: "text", text: "Update the figure." }],
  }
  const assistant: UIMessage = {
    id: "assistant",
    role: "assistant",
    parts: [full, modOld, modFull, slice, outline],
  }
  // modFull supersedes modOld, while full, modFull, and slice are distinct and kept.
  const request = chatRequest([user, assistant], hostedChatBodyBytes)
  expect(request.messages).toEqual([
    user,
    {
      ...assistant,
      parts: [
        full,
        {
          ...modOld,
          output: { message: "Superseded by a newer read_story result." },
        },
        modFull,
        slice,
        outline,
      ],
    },
  ])
  // When distinct slices still exceed the limit, fail explicitly rather than dropping them.
  expect(() =>
    chatRequest(
      [
        user,
        {
          id: "oversize",
          role: "assistant",
          parts: [
            read(
              "a",
              { declaration: "View" },
              { content: "à".repeat(70_000), startLine: 1, endLine: 20 }
            ),
            read(
              "b",
              { declaration: "Figure" },
              { content: "é".repeat(70_000), startLine: 30, endLine: 60 }
            ),
          ],
        },
      ],
      hostedChatBodyBytes
    )
  ).toThrow("This turn is too large to send.")
})

it("compacts rejected source only when read compaction leaves the retry oversized", async () => {
  const full = {
    type: "tool-read_story" as const,
    state: "output-available" as const,
    toolCallId: "full",
    input: { full: true },
    output: { content: "à".repeat(90_000) },
  }
  const rejected = {
    type: "tool-write_story" as const,
    state: "output-available" as const,
    toolCallId: "reject",
    input: { source: "é".repeat(60_000) },
    output: {
      ok: false,
      error: { code: "INVALID_CLASS", line: 12, column: 8 },
    },
  }
  const accepted = {
    ...rejected,
    toolCallId: "accept",
    input: { source: "next source" },
    output: { ok: true },
  }
  const user: UIMessage = {
    id: "user",
    role: "user",
    parts: [{ type: "text", text: "Rewrite the story." }],
  }
  const assistant: UIMessage = {
    id: "assistant",
    role: "assistant",
    parts: [full, rejected, accepted],
  }
  const request = chatRequest([user, assistant], hostedChatBodyBytes)
  expect(request.messages).toEqual([
    user,
    {
      ...assistant,
      parts: [
        full,
        { ...rejected, input: { source: "[Rejected source omitted]" } },
        accepted,
      ],
    },
  ])
  expect(Buffer.byteLength(JSON.stringify(request))).toBeLessThan(
    hostedChatBodyBytes
  )
  expect(await validateConversation(request.messages)).not.toBeNull()
  expect(assistant.parts[1]).toBe(rejected)
})

it("keeps only the newest view script screenshots", () => {
  const script = (toolCallId: string, data: string) => ({
    type: "tool-run_view_script" as const,
    toolCallId,
    state: "output-available" as const,
    input: { source: "export async function run() {}" },
    output: {
      ok: true,
      committed: false,
      captures: [{ id: "cap_1", mediaType: "image/webp", data }],
    },
  })
  const older = script("older", "A".repeat(100_000))
  const newer = script("newer", "B".repeat(100_000))
  const user: UIMessage = {
    id: "user",
    role: "user",
    parts: [{ type: "text", text: "Check the layout." }],
  }
  const first: UIMessage = { id: "first", role: "assistant", parts: [older] }
  const second: UIMessage = { id: "second", role: "assistant", parts: [newer] }
  const { captures: _captures, ...stripped } = older.output
  expect(latestCaptures([user, first, second])).toEqual([
    user,
    { ...first, parts: [{ ...older, output: stripped }] },
    second,
  ])
  const big: UIMessage = {
    id: "big",
    role: "assistant",
    parts: [script("big", "C".repeat(300_000))],
  }
  const request = chatRequest([user, big], hostedChatBodyBytes)
  expect(request.messages[1].parts[0]).toEqual({
    ...big.parts[0],
    output: stripped,
  })
})

function editStoryCall(
  state: "output-available" | "output-error",
  input: unknown
) {
  return [
    { id: "ask", role: "user", parts: [{ type: "text", text: "Edit it." }] },
    {
      id: "reply",
      role: "assistant",
      parts: [
        {
          type: "tool-edit_story",
          toolCallId: "edit",
          state,
          input,
          ...(state === "output-error"
            ? { errorText: "Invalid input for tool edit_story." }
            : { output: "Edited." }),
        },
      ],
    },
  ]
}

const edit = { old_string: "a", new_string: "b" }

it("keeps a conversation whose errored tool call had an invalid input", async () => {
  for (const input of [edit, { edits: Array(21).fill(edit) }, "edit"]) {
    const validated = await validateConversation(
      editStoryCall("output-error", input)
    )
    expect(validated?.[1]?.parts).toEqual([
      expect.objectContaining({
        type: "dynamic-tool",
        toolName: "edit_story",
        state: "output-error",
        input,
      }),
    ])
  }
  expect(
    await validateConversation(editStoryCall("output-error", { edits: [edit] }))
  ).not.toBeNull()
})

it("rejects a tool call with output whose input is invalid", async () => {
  for (const input of [edit, { edits: Array(21).fill(edit) }, "edit", {}]) {
    expect(
      await validateConversation(editStoryCall("output-available", input))
    ).toBeNull()
  }
  expect(
    await validateConversation(
      editStoryCall("output-available", { edits: [edit] })
    )
  ).not.toBeNull()
})

it("admits a dynamic tool part only as an errored author tool call", async () => {
  const dynamic = (part: object) => [
    { id: "ask", role: "user", parts: [{ type: "text", text: "Edit it." }] },
    {
      id: "reply",
      role: "assistant",
      parts: [
        {
          type: "dynamic-tool",
          toolName: "edit_story",
          toolCallId: "edit",
          input: edit,
          ...part,
        },
      ],
    },
  ]
  expect(
    await validateConversation(
      dynamic({ state: "output-error", errorText: "Invalid input." })
    )
  ).not.toBeNull()
  expect(
    await validateConversation(
      dynamic({ state: "output-available", output: "Edited." })
    )
  ).toBeNull()
  expect(
    await validateConversation(
      dynamic({
        toolName: "unknown_tool",
        state: "output-error",
        errorText: "Invalid input.",
      })
    )
  ).toBeNull()
})
