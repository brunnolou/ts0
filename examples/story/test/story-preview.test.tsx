import { renderTree, streamTsxView } from "@ts0/react"
import type { UIMessage } from "ai"
import { isValidElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { catalog, components } from "../src/catalog"
import { storySelection, userParts } from "../src/chat-selection"
import { datasets } from "../src/datasets"
import { createStory, seedSource } from "../src/story"
import type { StoryTree } from "../src/story"
import { inspectElement } from "../src/story-elements"
import { createStoryPreview, streamedWrite } from "../src/story-preview"
import { executeTool } from "../src/story-tools"

type Node = Exclude<StoryTree, string | null>

function findAll(node: StoryTree, type: string): Node[] {
  if (!node || typeof node === "string") {
    return []
  }
  return [
    ...(node.type === type ? [node] : []),
    ...node.children.flatMap((child) => findAll(child, type)),
  ]
}

function upTo(text: string) {
  return seedSource.slice(0, seedSource.indexOf(text))
}

// Feeds the source the way streamed tool input grows: whole, in steps.
async function stream(
  preview: ReturnType<typeof createStoryPreview>,
  source: string,
  complete = true
) {
  for (let end = 0; end < source.length; end += 400) {
    preview.show("write-1", source.slice(0, end), false)
  }
  preview.show("write-1", source, complete)
  if (complete) {
    await vi.waitFor(() => expect(preview.read()?.streaming).toBe(false))
  } else {
    await vi.waitFor(() =>
      expect(findAll(preview.read()?.frame?.tree ?? null, "h1")).toHaveLength(1)
    )
  }
}

describe("streamed report previews", () => {
  it("streams the seed in order with no failed frame after the view", async () => {
    const chunks = seedSource.match(/[^]{1,200}/g)!
    const pending: number[] = []
    let viewSeen = false
    for await (const event of streamTsxView(chunks, {
      catalog,
      data: { datasets },
      pending: "Pending",
    })) {
      if (event.type === "frame") {
        viewSeen ||= findAll(event.tree, "article").length > 0
        pending.push(findAll(event.tree, "Pending").length)
      } else if (event.type === "frame-error") {
        expect(viewSeen, event.error.message).toBe(false)
      } else if (event.type === "view") {
        // The final event compiles the whole source strictly.
        pending.push(findAll(event.tree, "Pending").length)
      } else {
        throw new Error(event.error.message)
      }
    }
    const fromView = pending.slice(pending.findIndex((count) => count > 0))
    expect(fromView[0]).toBe(8)
    expect(fromView.at(-1)).toBe(0)
    expect(fromView).toEqual(fromView.toSorted((a, b) => b - a))
  })

  it("renders frames of a partial source with pending blocks for unwritten components", async () => {
    const story = await createStory()
    const frames = []
    for await (const frame of story.preview(
      [upTo("function GapSteps(")],
      new AbortController().signal
    )) {
      frames.push(frame)
    }
    // Frames trail the text, so the last sections can still be pending.
    const { tree, css } = frames.at(-1)!
    const pending = findAll(tree, "Pending").length
    expect(pending).toBeGreaterThanOrEqual(4)
    expect(pending).toBeLessThanOrEqual(6)
    expect(findAll(tree, "h1")).toHaveLength(1)
    expect(findAll(tree, "Stat")).toHaveLength(0)
    expect(css).toContain(".story-preview .guest\\:mx-auto")
    const markup = renderToStaticMarkup(renderTree(tree, components))
    expect(markup).toContain("The hours after sunset")
    expect(markup.match(/class="story-pending"/g)).toHaveLength(pending)
  })

  it("renders guest-defined parts in completed drafts and carries their registry through review and history", async () => {
    const story = await createStory("export const View = () => <p>Original</p>")
    const original = story.read()
    const preview = createStoryPreview(story)
    const source = `
      import { createParts, definePrimitive } from "@ts0/ui-sdk/guest"

      export const status = () => definePrimitive({
        name: "story-status",
        state: () => ({}),
        api: () => ({}),
        slots: slot => ({ root: slot({ attrs: () => ({ role: "status" }) }) }),
      })

      export function View() {
        const Status = createParts(status, { root: "span" })
        return <p><Status.Root className="font-semibold">Ready</Status.Root></p>
      }
    `
    await stream(preview, source)
    const draft = preview.read()?.frame
    expect(draft).toBeDefined()
    const markup = (frame: NonNullable<typeof draft>) =>
      renderToStaticMarkup(renderTree(frame.tree, frame.components))
    expect(markup(draft!)).toMatch(/<span[^>]*role="status"[^>]*>Ready<\/span>/)
    expect(markup(draft!)).toContain('class="guest:font-semibold"')
    expect(story.read()).toBe(original)
    await story.readForModel(true)
    const proposal = await story.propose({ source }, "Add a status")
    if (!proposal.ok) {
      throw new Error(proposal.error.message)
    }
    expect(markup(proposal.frame)).toBe(markup(draft!))
    expect(await proposal.apply()).toMatchObject({ ok: true })
    const accepted = story.read()
    expect(accepted.components).toBe(proposal.frame.components)
    const part = findAll(accepted.tree, "Status$Root")[0]
    const origin = accepted.sourceOf(part)
    expect(origin).toBeDefined()
    expect(inspectElement(accepted, origin!)?.targets.at(-1)).toMatchObject({
      element: { name: "Status.Root" },
      text: { value: "Ready" },
    })
    expect(await story.undo()).toMatchObject({ ok: true })
    expect(markup(story.read())).toContain("Original")
    expect(await story.redo()).toMatchObject({ ok: true })
    expect(markup(story.read())).toBe(markup(draft!))
  })

  it("never persists or dispatches a preview, and admits the final write through the tools", async () => {
    const story = await createStory()
    const accepted = story.read()
    const published = vi.fn()
    story.subscribe(published)
    const dispatch = vi.spyOn(story, "dispatch")
    const preview = createStoryPreview(story)
    const next = seedSource.replace(
      "When the city can’t cool down",
      "A report after dusk"
    )
    await stream(preview, next)
    const { frame } = preview.read()!
    expect(renderToStaticMarkup(renderTree(frame!.tree, components))).toContain(
      "A report after dusk"
    )
    // A frame renders with no action sink, so its controls cannot dispatch.
    const toggle = renderTree(findAll(frame!.tree, "Switch")[0], components)
    if (!isValidElement<{ onCheckedChange(value: boolean): boolean }>(toggle)) {
      throw new Error("Expected a Switch element.")
    }
    expect(toggle.props.onCheckedChange(true)).toBe(false)
    expect(story.read()).toBe(accepted)
    expect(published).not.toHaveBeenCalled()
    expect(dispatch).not.toHaveBeenCalled()

    story.readForModel()
    expect(
      await executeTool(story, "write_story", { source: next })
    ).toMatchObject({ ok: true })
    preview.clear()
    expect(preview.read()).toBeUndefined()
    expect(story.read().source).toBe(next)
    expect(story.read().changes?.size).toBeGreaterThan(0)
  })

  it("carries fonts from admitted snapshots and drafts without honoring rejected classes", async () => {
    const story = await createStory(
      'export const View = () => <p className="font-editorial">Accepted</p>'
    )
    const accepted = story.read()
    expect(accepted.fonts).toEqual(["editorial"])
    const preview = createStoryPreview(story)
    const next =
      'export const View = () => <p className="md:font-display">Draft</p>'
    await stream(preview, next)
    expect(preview.read()?.frame?.fonts).toEqual(["display"])
    const rejected = next.replace(
      "md:font-display",
      "md:font-display font-ui font-code dark:font-handwritten"
    )
    preview.clear()
    await stream(preview, rejected)
    expect(preview.read()?.frame).toMatchObject({
      css: accepted.css,
      fonts: [],
    })
    await expect(story.write(rejected)).resolves.toMatchObject({
      ok: false,
      error: { code: "INVALID_CLASS" },
    })
    expect(story.read()).toBe(accepted)
    story.readForModel()
    const proposal = await story.propose({ source: next }, "Change the font")
    expect(proposal).toMatchObject({ ok: true, frame: { fonts: ["display"] } })
    if (proposal.ok) {
      expect(await proposal.apply()).toEqual({ ok: true })
      expect(story.read().fonts).toEqual(["display"])
    }
  })

  it("restores the last accepted report when the final write is rejected", async () => {
    const story = await createStory()
    const accepted = story.read()
    const preview = createStoryPreview(story)
    const next = seedSource.replace("<h1 ", '<h1 data-x="1" ')
    await stream(preview, next)
    expect(preview.read()?.frame).toBeDefined()
    story.readForModel()
    expect(
      await executeTool(story, "write_story", { source: next })
    ).toMatchObject({ ok: false })
    preview.clear()
    expect(preview.read()).toBeUndefined()
    expect(story.read()).toBe(accepted)
  })

  it("follows one write at a time and stops when the input stops", async () => {
    const story = await createStory()
    const preview = createStoryPreview(story)
    const listener = vi.fn()
    preview.subscribe(listener)
    await stream(preview, seedSource, false)
    expect(preview.read()?.streaming).toBe(true)
    const calls = listener.mock.calls.length
    preview.show("write-1", seedSource.slice(0, 400), false)
    expect(listener).toHaveBeenCalledTimes(calls + 1)
    preview.clear()
    expect(preview.read()).toBeUndefined()
    preview.show("write-2", "export const View = () => <p>Next</p>", true)
    await vi.waitFor(() => expect(preview.read()?.streaming).toBe(false))
    expect(
      renderToStaticMarkup(renderTree(preview.read()!.frame!.tree, components))
    ).toBe("<p>Next</p>")
  })

  it("restarts from a source that does not extend the last one", async () => {
    const story = await createStory()
    const preview = createStoryPreview(story)
    await stream(preview, seedSource, false)
    const { frame } = preview.read()!
    // Streamed tool input can be revised, including the finished source.
    preview.show("write-1", "export const View = () => <p>Revised</p>", true)
    expect(preview.read()).toEqual({ frame, streaming: true })
    await vi.waitFor(() => expect(preview.read()?.streaming).toBe(false))
    expect(
      renderToStaticMarkup(renderTree(preview.read()!.frame!.tree, components))
    ).toBe("<p>Revised</p>")
  })

  it("stops following a write once its stream ends early", async () => {
    const story = await createStory()
    const preview = createStoryPreview(story)
    const listener = vi.fn()
    preview.subscribe(listener)
    const view = "export const View = () => <p>Long</p>\n"
    // Past the source limit the stream ends, and more text cannot fix it.
    const long = view + "//".padEnd(65_536, "x")
    preview.show("write-1", long, false)
    await vi.waitFor(() => expect(preview.read()?.streaming).toBe(false))
    const calls = listener.mock.calls.length
    preview.show("write-1", long + "\nconst more = 1", true)
    expect(listener).toHaveBeenCalledTimes(calls)
    expect(preview.read()?.streaming).toBe(false)
  })

  it("reads the partial write_story source from streamed tool input", () => {
    const message = (state: string, input: unknown): UIMessage => ({
      id: "reply",
      role: "assistant",
      parts: [
        {
          type: "tool-write_story",
          toolCallId: "write-1",
          state,
          input,
        } as UIMessage["parts"][number],
      ],
    })
    expect(
      streamedWrite(message("input-streaming", { source: "export" }), true)
    ).toEqual({ id: "write-1", source: "export", complete: false })
    expect(
      streamedWrite(message("input-streaming", { source: "export" }), false)
    ).toBeUndefined()
    expect(streamedWrite(message("input-streaming", {}), true)).toBeUndefined()
    expect(
      streamedWrite(message("input-available", { source: "done" }), false)
    ).toEqual({ id: "write-1", source: "done", complete: true })
    expect(
      streamedWrite(
        { ...message("output-available", { source: "done" }) },
        false
      )
    ).toBeUndefined()
  })
})

describe("selected element context", () => {
  it("attaches the selected source line and its component to the next message", async () => {
    const snapshot = (await createStory()).read()
    const table = findAll(snapshot.tree, "DataTable")[0]
    const point = snapshot.sourceOf(table)!
    const { targets } = inspectElement(snapshot, point)!
    const selection = storySelection(
      snapshot,
      targets.at(-1)!,
      snapshot.revision
    )
    expect(selection).toMatchObject({
      line: point.line,
      declaration: "DistrictLookup",
      revision: snapshot.revision,
    })
    expect(selection.text).toMatch(/^<DataTable/)
    const parts = userParts("Sort by canopy.", null, selection)
    expect(parts).toEqual([
      { type: "text", text: "Sort by canopy." },
      {
        type: "text",
        text: expect.stringContaining(
          `Selected <DataTable> at line ${point.line}, column ${point.column} in DistrictLookup.`
        ),
      },
    ])
    expect(selection.context).toContain(`
${point.line}| <DataTable`)
    expect(userParts("Sort by canopy.")).toEqual([parts[0]])
  })
})
