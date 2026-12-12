import { describe, expect, it } from "vitest"
import { storyAuthor } from "../server/story-model.ts"
import { catalog } from "../src/catalog"
import { createStory, storyData } from "../src/story"
import type { StoryProposal } from "../src/story"
import type { PreviewSession } from "@ts0/ai/view-script"
import { declinedChange, storyDocument, withLayout } from "../src/story-script"
import { executeTool } from "../src/story-tools"
import {
  authorToolDefinitions,
  validateConversation,
} from "../src/tool-definitions"

const entry = `import { Figure } from "lib:figure"
export const View = () => (
  <article>
    <Figure title="First" />
  </article>
)
`
const figure = `export function Figure({ title }) {
  return <figure><h2 className="text-xs">{title}</h2></figure>
}
`
const plain = `export const View = () => <p className="text-xs">Plain</p>`
// A 1 x 1 PNG.
const pixel =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="

function renamed(title: string) {
  return {
    source: entry,
    modules: { "lib:figure": figure.replaceAll("h2", title) },
  }
}

describe("Story view script document", () => {
  it("reads the revision and commits the source and modules at once", async () => {
    const story = await createStory(plain)
    const document = storyDocument(story, "message-1")
    expect(document.read()).toEqual({ revision: 0, source: plain })
    expect(
      await document.commit(0, {
        source: entry,
        modules: { "lib:figure": figure },
      })
    ).toBe(true)
    const snapshot = story.read()
    expect(snapshot).toMatchObject({
      revision: 1,
      source: entry,
      moduleSources: { "lib:figure": figure },
    })
    expect(snapshot.history.revisions.at(-1)).toMatchObject({
      message: "message-1",
      modules: { "lib:figure": figure },
    })
    expect(document.read()).toEqual({
      revision: 1,
      source: entry,
      modules: { "lib:figure": figure },
    })
  })

  it("is stale only when the revision moved", async () => {
    const story = await createStory(plain)
    const document = storyDocument(story)
    // A user edit leaves the model's reads stale, not the script's revision.
    await story.write(plain.replace("Plain", "Edited"))
    expect(story.stale()).toBe(true)
    expect(await document.commit(0, { source: entry, modules: {} })).toBe(false)
    expect(await document.commit("1", { source: plain })).toBe(false)
    expect(story.read().source).toContain("Edited")
    const scripted = plain.replace("Plain", "Scripted")
    expect(await document.commit(1, { source: scripted })).toBe(true)
    expect(story.read().source).toBe(scripted)
    // The model never read the edit, so its earlier reads stay stale.
    expect(story.stale()).toBe(true)
  })

  it("marks the commit as read only when the model had read the current files", async () => {
    const story = await createStory(plain)
    story.readForModel()
    expect(await storyDocument(story).commit(0, renamed("h3"))).toBe(true)
    expect(story.stale(true)).toBe(false)
  })

  it("passes Story's refusals through verbatim", async () => {
    const story = await createStory(plain)
    const document = storyDocument(story)
    const invalidClass = await document.commit(0, {
      source: plain.replace("text-xs", "!text-xs"),
    })
    expect(invalidClass).toMatchObject({
      code: "INVALID_CLASS",
      message: expect.stringContaining("!text-xs"),
    })
    expect(
      await document.commit(0, {
        source: `export const View = () => <Button onClick={{ type: "go" }}>Go</Button>`,
      })
    ).toEqual({
      code: "INVALID_STATE_EXPORTS",
      message:
        "Views with action handlers must export initialState and reducer.",
    })
    expect(
      await document.commit(0, {
        source: `export const initialState = () => ({ text: "x".repeat(17000) })
export const reducer = (state) => state
export const View = () => <p>Big</p>`,
      })
    ).toEqual({
      code: "INVALID_STATE",
      message: "Story state must fit in 16 KiB of serialized JSON.",
    })
    expect(story.read()).toMatchObject({ revision: 0, source: plain })
  })

  it("waits for the user's review and reports a decline", async () => {
    const story = await createStory(plain)
    const proposals: StoryProposal[] = []
    const declined = storyDocument(story, "message-1", async (proposal) => {
      proposals.push(proposal)
      return declinedChange
    })
    expect(await declined.commit(0, renamed("h3"))).toEqual({
      code: "DECLINED",
      message: "The user declined this change. Do not retry it.",
    })
    expect(proposals[0].frame.css).toContain("text-xs")
    expect(story.read().revision).toBe(0)

    const applied = storyDocument(story, "message-1", (proposal) =>
      proposal.apply()
    )
    expect(await applied.commit(0, renamed("h3"))).toBe(true)
    expect(story.read().moduleSources["lib:figure"]).toContain("h3")

    const overtaken = storyDocument(story, "message-1", async (proposal) => {
      await story.write(plain)
      return proposal.apply()
    })
    expect(await overtaken.commit(1, renamed("h4"))).toBe(false)
    expect(story.read().source).toBe(plain)
  })
})

describe("Story view script styles", () => {
  it("returns guest CSS or refuses rejected classes", async () => {
    const story = await createStory(plain)
    const css = story.compileView({ source: plain })
    expect(await css.styles(css.view.render(storyData, {}))).toContain(
      "font-size"
    )
    const rejected = story.compileView({
      source: plain.replace("text-xs", "!text-xs"),
    })
    expect(await rejected.styles(rejected.view.render(storyData, {}))).toEqual({
      code: "INVALID_CLASS",
      message: expect.stringContaining("!text-xs"),
    })
    const modules = story.compileView(renamed("h3"))
    expect(modules.components).toBeDefined()
    expect(modules.view.render(storyData, {})).not.toBeNull()
  })

  it("runs a script that edits and commits through the story", async () => {
    const story = await createStory(plain)
    const source = `import { commit, editView } from "ts0:view"
export async function run() {
  const edit = await editView({ edits: [{ old_string: "text-xs", new_string: "!text-xs" }] })
  if (!edit.ok) {
    return edit
  }
  return await commit()
}`
    expect(
      await executeTool(story, "run_view_script", { source })
    ).toMatchObject({
      ok: true,
      committed: false,
      value: { ok: false, error: { code: "INVALID_CLASS" } },
    })
    const fixed = source.replace("!text-xs", "text-sm")
    expect(
      await executeTool(story, "run_view_script", { source: fixed }, "m")
    ).toMatchObject({ ok: true, committed: true })
    expect(story.read().source).toContain("text-sm")
  })
})

describe("Story direct write layout", () => {
  it("adds the saved story's audit at phone and desktop widths", async () => {
    const story = await createStory()
    const issues = [
      {
        kind: "small-text" as const,
        severity: "error" as const,
        message: "<td> text is 9px, below the 11px minimum.",
        selector: ":scope > td",
        instanceId: "inst_1",
        rect: { x: 0, y: 0, width: 10, height: 10 },
      },
    ]
    const mounts: Parameters<PreviewSession["mount"]>[0][] = []
    const session: PreviewSession = {
      mount: async (input) => {
        mounts.push(input)
        return { ok: true, viewport: input.viewport!, errors: [] }
      },
      auditLayout: async () => ({
        ok: true,
        viewport: { width: 1, height: 1 },
        issues,
      }),
      interact: async () => ({ ok: true, commands: [], errors: [] }),
      query: async () => ({ ok: true, count: 0, matches: [] }),
      capture: async () => ({
        ok: false,
        error: { code: "CAPTURE_UNAVAILABLE", message: "x" },
      }),
      dispose: () => {},
    }
    const preview = { createSession: () => session }
    const saved = await executeTool(
      story,
      "edit_story",
      {
        edits: [
          {
            old_string: "When the city can’t cool down",
            new_string: "After dusk",
          },
        ],
      },
      "m"
    )
    const { instanceId: _id, ...issue } = issues[0]!
    expect(await withLayout(story, saved, preview)).toMatchObject({
      ok: true,
      layout: [
        { viewport: { width: 375, height: 800 }, issues: [issue] },
        { viewport: { width: 1280, height: 800 }, issues: [issue] },
      ],
    })
    const { view } = mounts[0]!
    const tree = view.render(storyData, view.initialState!(storyData))
    expect(JSON.stringify(tree)).toContain("After dusk")
    expect(mounts[0]!.styles).toBeDefined()
    expect(mounts[0]!.components).toBeDefined()
    const failed = { ok: false, error: { code: "NO_MATCH", message: "x" } }
    expect(await withLayout(story, failed, preview)).toBe(failed)
    expect(await withLayout(story, saved, undefined)).toBe(saved)
    expect(mounts).toHaveLength(2)
  })
})

describe("Story view script definitions", () => {
  it("offers run_view_script with the catalog's module and preview effects", async () => {
    const tool = authorToolDefinitions.run_view_script
    expect(tool.description).toContain("ts0:preview")
    const author = storyAuthor({ script: true, preview: true })
    expect(author.tools.run_view_script).toBeDefined()
    expect(author.instructions).toContain('Import from "ts0:preview"')
    expect(author.instructions).toContain(
      "Use run_view_script only when the edits need logic, such as a loop or a condition over the source, or a check in the live preview before they are saved."
    )
    expect(author.instructions).toContain(
      "Every saved edit_element, edit_story, write_story or run_view_script returns layout, the layout audit of the saved story at 375×800 and 1280×800"
    )
    expect(author.instructions).toContain('[class~="guest:mt-10"]')
    for (const removed of [
      "for every layout change",
      "Look at a capture of each change",
    ]) {
      expect(author.instructions).not.toContain(removed)
    }
    expect(author.instructions).toContain("listComponents({ prefix })")
    expect(author.instructions).toContain(JSON.stringify(catalog.module))
    expect(storyAuthor().tools).not.toHaveProperty("run_view_script")
    expect(storyAuthor().instructions).not.toContain("run_view_script")
    const narrow =
      "On a narrow viewport, let wide content scroll inside an overflow-x-auto box or stack, and keep a requested table a table; never shrink text to make it fit."
    for (const instructions of [
      author.instructions,
      storyAuthor().instructions,
      storyAuthor({ script: true }).instructions,
    ]) {
      expect(instructions.split(narrow)).toHaveLength(2)
    }
    const noPreview = storyAuthor({ script: true }).instructions
    expect(noPreview).not.toContain("ts0:preview")
    expect(noPreview).not.toContain("returns layout")
    expect(noPreview).not.toContain("guest:")
    expect(noPreview).not.toContain("capture(")
    expect(noPreview).toContain(
      "Use run_view_script only when the edits need logic, such as a loop or a condition over the source."
    )
  })

  it("audits direct writes without offering run_view_script", () => {
    const author = storyAuthor({ preview: true })
    expect(author.tools).not.toHaveProperty("run_view_script")
    expect(author.instructions).not.toContain("run_view_script")
    expect(author.instructions).toContain(
      "Every saved edit_element, edit_story or write_story returns layout, the layout audit of the saved story at 375×800 and 1280×800"
    )
    expect(storyAuthor().instructions).not.toContain("returns layout")
  })

  it("sends captures to the model as images", async () => {
    const output = {
      ok: true,
      committed: true,
      value: null,
      budget: { fuelUsed: 1, peakMemory: 1, committedEffects: 1 },
      captures: [
        {
          id: "cap_1",
          mediaType: "image/png",
          data: pixel,
          width: 1,
          height: 1,
        },
      ],
    }
    expect(
      await authorToolDefinitions.run_view_script.toModelOutput({ output })
    ).toMatchObject({
      type: "content",
      value: [
        { type: "text", text: expect.stringContaining('"cap_1"') },
        {
          type: "file",
          mediaType: "image/png",
          data: { type: "data", data: pixel },
        },
      ],
    })
    expect(
      await validateConversation([
        {
          id: "user",
          role: "user",
          parts: [{ type: "text", text: "Tighten the layout." }],
        },
        {
          id: "assistant",
          role: "assistant",
          parts: [
            {
              type: "tool-run_view_script",
              toolCallId: "script",
              state: "output-available",
              input: { source: "export async function run() {}" },
              output,
            },
          ],
        },
      ])
    ).toHaveLength(2)
  })
})
