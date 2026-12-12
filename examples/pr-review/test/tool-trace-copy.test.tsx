// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import type { ComponentProps } from "react"
import { expect, it, vi } from "vitest"
import { AssistantMessage } from "../src/components/host/floating-chat-panel"

it("copies ordered collapsed steps with details, handles failure and streaming updates", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const writeText = vi.fn().mockResolvedValue(undefined)
  const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard")
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  })
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  const message: ComponentProps<typeof AssistantMessage>["message"] = {
    id: "assistant",
    role: "assistant",
    parts: [
      {
        type: "dynamic-tool",
        toolName: "read_view",
        toolCallId: "read",
        state: "output-available",
        input: { prompt: "HIDDEN PROMPT" },
        output: {
          source: "SECRET SOURCE",
          startLine: 1,
          endLine: 4,
          totalLines: 10,
        },
      },
      {
        type: "dynamic-tool",
        toolName: "edit_view",
        toolCallId: "edit",
        state: "output-available",
        input: {},
        output: {
          ok: false,
          error: {
            code: "COMPILE",
            message: "Invalid element",
            line: 3,
            column: 7,
          },
        },
      },
      {
        type: "dynamic-tool",
        toolName: "write_view",
        toolCallId: "write",
        state: "input-streaming",
        input: { source: "SECRET SOURCE\nSECOND LINE" },
      },
    ],
  }
  const button = () =>
    Array.from(container.querySelectorAll("button")).find((item) =>
      item.textContent?.includes("Copy trace")
    )!
  try {
    await act(() => root.render(<AssistantMessage message={message} />))
    expect(container.querySelectorAll('[data-slot="trace"]')).toHaveLength(1)
    expect(container.querySelectorAll("button button")).toHaveLength(0)
    expect(container.querySelectorAll('[aria-expanded="false"]')).toHaveLength(
      3
    )
    button().focus()
    expect(document.activeElement).toBe(button())
    await act(() => button().click())
    expect(writeText).toHaveBeenLastCalledWith(
      [
        "1. Read view (read_view)",
        "Status: output-available · done",
        "Lines 1–4 of 10.",
        "",
        "2. Edit source (edit_view)",
        "Status: output-available · COMPILE",
        "COMPILE at 3:7: Invalid element",
        "Nothing was saved. The model can repair and retry.",
        "",
        "3. Write view (write_view)",
        "Status: input-streaming · 2 lines",
        "Streaming into the live preview.",
      ].join("\n")
    )
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      "Trace copied."
    )
    const completed: ComponentProps<typeof AssistantMessage>["message"] = {
      ...message,
      parts: [
        ...message.parts.slice(0, 2),
        {
          type: "dynamic-tool",
          toolName: "write_view",
          toolCallId: "write",
          state: "output-available",
          input: {},
          output: {
            budget: {
              fuelUsed: 12,
              maxFuel: 100,
              peakMemory: 40,
              maxMemory: 200,
            },
          },
        },
      ],
    }
    await act(() => root.render(<AssistantMessage message={completed} />))
    expect(container.querySelector('[role="status"]')?.textContent).toBe("")
    writeText.mockRejectedValueOnce(new Error("denied"))
    await act(() => button().click())
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      "Could not copy trace. Try again."
    )
    await act(() => button().click())
    expect(writeText.mock.lastCall?.[0]).toContain(
      "fuel 12 / 100 · memory 40 / 200 B"
    )
    expect(writeText.mock.lastCall?.[0]).not.toMatch(
      /SECRET SOURCE|HIDDEN PROMPT/
    )
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      "Trace copied."
    )
    await act(() =>
      root.render(
        <AssistantMessage
          message={{
            ...message,
            parts: [
              message.parts[0]!,
              { type: "text", text: "A separate trace follows." },
              {
                type: "dynamic-tool",
                toolName: "edit_view",
                toolCallId: "failed",
                state: "output-error",
                input: {},
                errorText: "Transport failed",
              },
            ],
          }}
        />
      )
    )
    const copies = Array.from(container.querySelectorAll("button")).filter(
      (item) => item.textContent?.includes("Copy trace")
    )
    expect(copies).toHaveLength(2)
    await act(() => copies[1]!.click())
    expect(writeText).toHaveBeenLastCalledWith(
      "1. Edit source (edit_view)\nStatus: output-error · error\nTransport failed"
    )
  } finally {
    await act(() => root.unmount())
    container.remove()
    if (clipboard) {
      Object.defineProperty(navigator, "clipboard", clipboard)
    } else {
      Reflect.deleteProperty(navigator, "clipboard")
    }
    vi.unstubAllGlobals()
  }
})
