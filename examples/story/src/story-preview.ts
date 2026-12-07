import { getToolName, isToolUIPart } from "ai"
import type { UIMessage } from "ai"
import type { Story, StoryFrame } from "./story"

type StoryDraft = {
  // The latest frame. Absent until the first one arrives.
  readonly frame?: StoryFrame
  // True until the whole source has arrived and its last frame is drawn.
  readonly streaming: boolean
}

// A growing source, pushed whole each time and read as appended chunks.
function sourceFeed() {
  let text = ""
  let sent = 0
  let ended = false
  let wake = () => {}
  async function* chunks() {
    while (true) {
      if (sent < text.length) {
        const chunk = text.slice(sent)
        sent = text.length
        yield chunk
      } else if (ended) {
        return
      } else {
        await new Promise<void>((resolve) => {
          wake = resolve
        })
      }
    }
  }
  return {
    chunks: chunks(),
    text: () => text,
    extends: (next: string) => !ended && next.startsWith(text),
    push(next: string) {
      text = next
      wake()
    },
    end() {
      ended = true
      wake()
    },
  }
}

// Previews the write that the assistant is still streaming. A draft is only
// shown: it never changes the story's accepted source, state or storage.
function createStoryPreview(story: Story) {
  let draft: StoryDraft | undefined
  type Run = {
    id: string
    feed: ReturnType<typeof sourceFeed>
    controller: AbortController
    // The preview stream is over. It ends early only past the source limit,
    // which more text cannot fix and the write refuses as well.
    done: boolean
  }
  let run: Run | undefined
  const listeners = new Set<() => void>()

  function publish(next: StoryDraft | undefined) {
    draft = next
    for (const listener of listeners) {
      listener()
    }
  }

  function stop() {
    run?.controller.abort()
    run?.feed.end()
    run = undefined
  }

  async function follow(current: Run) {
    const { signal } = current.controller
    try {
      for await (const frame of story.preview(current.feed.chunks, signal)) {
        publish({ frame, streaming: true })
      }
    } finally {
      if (!signal.aborted) {
        current.done = true
        current.feed.end()
        publish({ frame: draft?.frame, streaming: false })
      }
    }
  }

  function start(id: string, source: string, frame: StoryDraft["frame"]) {
    stop()
    const current: Run = {
      id,
      feed: sourceFeed(),
      controller: new AbortController(),
      done: false,
    }
    run = current
    current.feed.push(source)
    publish({ frame, streaming: true })
    void follow(current).catch(() => undefined)
    return current
  }

  return {
    read: () => draft,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    // Called with the whole source so far each time more of it arrives. A
    // source that does not extend the last one restarts the preview from it.
    show(id: string, source: string, complete: boolean) {
      let current = run?.id === id ? run : undefined
      if (current?.done || current?.feed.text() === source) {
        if (complete) {
          current.feed.end()
        }
        return
      }
      if (current?.feed.extends(source)) {
        current.feed.push(source)
      } else {
        // A restarted write keeps its last frame until the new stream draws one.
        current = start(id, source, current && draft?.frame)
      }
      if (complete) {
        current.feed.end()
      }
    },
    clear() {
      stop()
      if (draft !== undefined) {
        publish(undefined)
      }
    },
    review(frame: StoryFrame) {
      stop()
      publish({ frame, streaming: false })
    },
  }
}

// The write_story call whose source is arriving or awaiting admission.
function streamedWrite(message: UIMessage | undefined, busy: boolean) {
  for (const part of message?.parts ?? []) {
    if (
      isToolUIPart(part) &&
      !part.providerExecuted &&
      getToolName(part) === "write_story" &&
      ((busy && part.state === "input-streaming") ||
        part.state === "input-available")
    ) {
      const input: unknown = part.input
      const source =
        input && typeof input === "object" && "source" in input
          ? input.source
          : undefined
      return typeof source === "string"
        ? {
            id: part.toolCallId,
            source,
            complete: part.state === "input-available",
          }
        : undefined
    }
  }
}

type StoryPreview = ReturnType<typeof createStoryPreview>

export { createStoryPreview, streamedWrite }
export type { StoryDraft, StoryPreview }
